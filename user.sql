-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Sep 27, 2025 at 05:26 PM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.0.30

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `user`
--

DELIMITER $$
--
-- Procedures
--
CREATE DEFINER=`root`@`localhost` PROCEDURE `ProcessTuitionPayment` (IN `p_userId` INT, IN `p_mssv` INT, IN `p_amount` BIGINT, IN `p_payment_method` VARCHAR(50), OUT `p_result` VARCHAR(100), OUT `p_transaction_code` VARCHAR(64), OUT `p_new_balance` BIGINT)   BEGIN
    DECLARE v_user_balance BIGINT DEFAULT 0;
    DECLARE v_tuition_fee BIGINT DEFAULT 0;
    DECLARE v_paid_amount BIGINT DEFAULT 0;
    DECLARE v_remaining BIGINT DEFAULT 0;
    DECLARE v_new_balance BIGINT DEFAULT 0;
    DECLARE v_student_name VARCHAR(100) DEFAULT '';
    DECLARE v_class_name VARCHAR(50) DEFAULT '';
    DECLARE v_transaction_code VARCHAR(64);
    DECLARE v_current_datetime VARCHAR(64);
    DECLARE v_content VARCHAR(255);
    DECLARE v_processing_id INT;
    
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        
        -- Log lỗi
        INSERT INTO payment_logs (transaction_code, user_id, student_id, action, details)
        VALUES (COALESCE(v_transaction_code, 'ERROR'), p_userId, p_mssv, 'payment_failed', 'Database error occurred');
        
        SET p_result = 'ERROR: Giao dịch thất bại do lỗi hệ thống';
        SET p_transaction_code = NULL;
        SET p_new_balance = 0;
    END;

    START TRANSACTION;
    
    -- Tạo mã giao dịch unique
    SET v_current_datetime = DATE_FORMAT(NOW(), '%d/%m/%Y %H:%i:%s');
    SET v_transaction_code = CONCAT('PAY_', DATE_FORMAT(NOW(), '%Y%m%d%H%i%s'), '_', LPAD(FLOOR(RAND() * 9999), 4, '0'));
    
    -- Log bắt đầu giao dịch
    INSERT INTO payment_logs (transaction_code, user_id, student_id, action, details)
    VALUES (v_transaction_code, p_userId, p_mssv, 'payment_start', CONCAT('Amount: ', p_amount, ', Method: ', p_payment_method));
    
    -- Kiểm tra user tồn tại và lấy số dư
    SELECT balance INTO v_user_balance 
    FROM users 
    WHERE userId = p_userId AND status = 'active';
    
    IF v_user_balance IS NULL THEN
        SET p_result = 'ERROR: Người dùng không tồn tại hoặc đã bị khóa';
        SET p_transaction_code = NULL;
        SET p_new_balance = 0;
        ROLLBACK;
    ELSE
        -- Log check balance
        INSERT INTO payment_logs (transaction_code, user_id, student_id, action, details)
        VALUES (v_transaction_code, p_userId, p_mssv, 'balance_check', CONCAT('Current balance: ', v_user_balance));
        
        -- Kiểm tra sinh viên và lấy thông tin
        SELECT soTien, hoTen, class_name INTO v_tuition_fee, v_student_name, v_class_name
        FROM schoolfee 
        WHERE mssv = p_mssv;
        
        IF v_tuition_fee IS NULL THEN
            SET p_result = 'ERROR: Không tìm thấy thông tin sinh viên';
            SET p_transaction_code = NULL;
            SET p_new_balance = 0;
            ROLLBACK;
        ELSE
            -- Tính số tiền đã thanh toán
            SELECT COALESCE(SUM(transactionAmount), 0) INTO v_paid_amount
            FROM transactionhistory 
            WHERE mssv = p_mssv AND status = 'completed';
            
            SET v_remaining = v_tuition_fee - v_paid_amount;
            
            -- Log validation
            INSERT INTO payment_logs (transaction_code, user_id, student_id, action, details)
            VALUES (v_transaction_code, p_userId, p_mssv, 'validation', 
                   CONCAT('Tuition: ', v_tuition_fee, ', Paid: ', v_paid_amount, ', Remaining: ', v_remaining));
            
            -- Validation checks
            IF v_user_balance < p_amount THEN
                SET p_result = 'ERROR: Số dư không đủ để thanh toán';
                SET p_transaction_code = NULL;
                SET p_new_balance = v_user_balance;
                ROLLBACK;
            ELSEIF p_amount <= 0 THEN
                SET p_result = 'ERROR: Số tiền thanh toán phải lớn hơn 0';
                SET p_transaction_code = NULL;
                SET p_new_balance = v_user_balance;
                ROLLBACK;
            ELSEIF p_amount > v_remaining THEN
                SET p_result = CONCAT('ERROR: Số tiền thanh toán (', FORMAT(p_amount, 0), '₫) vượt quá số tiền cần đóng (', FORMAT(v_remaining, 0), '₫)');
                SET p_transaction_code = NULL;
                SET p_new_balance = v_user_balance;
                ROLLBACK;
            ELSEIF v_remaining <= 0 THEN
                SET p_result = 'ERROR: Học phí đã được thanh toán đầy đủ';
                SET p_transaction_code = NULL;
                SET p_new_balance = v_user_balance;
                ROLLBACK;
            ELSE
                -- Tạo processing record
                INSERT INTO transactionprocessing (
                    userId, mssv, transactionHistoryCode, 
                    transactionTime, status, amount, payment_method
                ) VALUES (
                    p_userId, p_mssv, v_transaction_code,
                    v_current_datetime, 'processing', p_amount, p_payment_method
                );
                
                SET v_processing_id = LAST_INSERT_ID();
                
                -- Tính toán số dư mới
                SET v_new_balance = v_user_balance - p_amount;
                SET v_content = CONCAT('Thanh toán học phí - ', v_student_name, ' (', v_class_name, ') - MSSV: ', p_mssv);
                
                -- Cập nhật số dư người dùng
                UPDATE users 
                SET balance = v_new_balance, updated_at = NOW()
                WHERE userId = p_userId;
                
                -- Tạo bản ghi lịch sử giao dịch
                INSERT INTO transactionhistory (
                    transactionHistoryCode, userId, mssv, studentName,
                    dayTrade, transactionAmount, balanceAfterTransaction, 
                    content, status, payment_method
                ) VALUES (
                    v_transaction_code, p_userId, p_mssv, v_student_name,
                    v_current_datetime, p_amount, v_new_balance,
                    v_content, 'completed', p_payment_method
                );
                
                -- Cập nhật processing status
                UPDATE transactionprocessing 
                SET status = 'completed', updated_at = NOW()
                WHERE transactionProcessingCode = v_processing_id;
                
                -- Cập nhật trạng thái học phí
                SET v_paid_amount = v_paid_amount + p_amount;
                IF v_paid_amount >= v_tuition_fee THEN
                    UPDATE schoolfee 
                    SET status = 'paid', updated_at = NOW()
                    WHERE mssv = p_mssv;
                ELSE
                    UPDATE schoolfee 
                    SET status = 'partial', updated_at = NOW()
                    WHERE mssv = p_mssv;
                END IF;
                
                -- Log success
                INSERT INTO payment_logs (transaction_code, user_id, student_id, action, details)
                VALUES (v_transaction_code, p_userId, p_mssv, 'payment_success', 
                       CONCAT('Payment completed. New balance: ', v_new_balance));
                
                SET p_result = 'SUCCESS: Thanh toán thành công';
                SET p_transaction_code = v_transaction_code;
                SET p_new_balance = v_new_balance;
                
                COMMIT;
            END IF;
        END IF;
    END IF;
END$$

CREATE DEFINER=`root`@`localhost` PROCEDURE `TopUpBalance` (IN `p_userId` INT, IN `p_amount` BIGINT, IN `p_description` VARCHAR(255), OUT `p_result` VARCHAR(100), OUT `p_new_balance` BIGINT)   BEGIN
    DECLARE v_current_balance BIGINT DEFAULT 0;
    DECLARE v_new_balance BIGINT DEFAULT 0;
    DECLARE v_transaction_code VARCHAR(64);
    DECLARE v_current_datetime VARCHAR(64);
    
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        SET p_result = 'ERROR: Nạp tiền thất bại';
        SET p_new_balance = 0;
    END;

    START TRANSACTION;
    
    SET v_current_datetime = DATE_FORMAT(NOW(), '%d/%m/%Y %H:%i:%s');
    SET v_transaction_code = CONCAT('TOP_', DATE_FORMAT(NOW(), '%Y%m%d%H%i%s'), '_', LPAD(FLOOR(RAND() * 9999), 4, '0'));
    
    -- Lấy số dư hiện tại
    SELECT balance INTO v_current_balance 
    FROM users 
    WHERE userId = p_userId AND status = 'active';
    
    IF v_current_balance IS NULL THEN
        SET p_result = 'ERROR: Người dùng không tồn tại';
        SET p_new_balance = 0;
        ROLLBACK;
    ELSEIF p_amount <= 0 THEN
        SET p_result = 'ERROR: Số tiền nạp phải lớn hơn 0';
        SET p_new_balance = v_current_balance;
        ROLLBACK;
    ELSEIF p_amount > 100000000 THEN -- Giới hạn 100 triệu
        SET p_result = 'ERROR: Số tiền nạp quá lớn (tối đa 100,000,000₫)';
        SET p_new_balance = v_current_balance;
        ROLLBACK;
    ELSE
        SET v_new_balance = v_current_balance + p_amount;
        
        -- Cập nhật số dư
        UPDATE users 
        SET balance = v_new_balance, updated_at = NOW()
        WHERE userId = p_userId;
        
        -- Tạo bản ghi lịch sử (không cần mssv cho topup)
        INSERT INTO transactionhistory (
            transactionHistoryCode, userId, mssv, studentName,
            dayTrade, transactionAmount, balanceAfterTransaction, 
            content, status, payment_method
        ) VALUES (
            v_transaction_code, p_userId, 0, 'N/A',
            v_current_datetime, p_amount, v_new_balance, 
            COALESCE(p_description, 'Nạp tiền vào tài khoản'), 'completed', 'top_up'
        );
        
        SET p_result = 'SUCCESS: Nạp tiền thành công';
        SET p_new_balance = v_new_balance;
        COMMIT;
    END IF;
END$$

--
-- Functions
--
CREATE DEFINER=`root`@`localhost` FUNCTION `FormatCurrency` (`amount` BIGINT) RETURNS VARCHAR(50) CHARSET utf8mb4 COLLATE utf8mb4_unicode_ci DETERMINISTIC READS SQL DATA BEGIN
    RETURN CONCAT(FORMAT(amount, 0), '₫');
END$$

DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `otp_management`
--

CREATE TABLE `otp_management` (
  `otpId` int(11) NOT NULL,
  `userId` int(11) DEFAULT NULL,
  `otp` varchar(10) DEFAULT NULL,
  `token` varchar(255) DEFAULT NULL,
  `time_send` varchar(64) DEFAULT NULL,
  `expires_at` timestamp NULL DEFAULT NULL,
  `is_used` tinyint(1) DEFAULT 0,
  `purpose` enum('login','payment','reset_password') DEFAULT 'login',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `payment_logs`
--

CREATE TABLE `payment_logs` (
  `log_id` int(11) NOT NULL,
  `transaction_code` varchar(64) NOT NULL,
  `user_id` int(11) NOT NULL,
  `student_id` int(11) NOT NULL,
  `action` enum('payment_start','payment_success','payment_failed','balance_check','validation') DEFAULT 'payment_start',
  `details` text DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `user_agent` text DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `payment_logs`
--

INSERT INTO `payment_logs` (`log_id`, `transaction_code`, `user_id`, `student_id`, `action`, `details`, `ip_address`, `user_agent`, `created_at`) VALUES
(4, 'PAY_20250927080026_8395', 51900001, 52000101, 'payment_failed', 'Database error occurred', NULL, NULL, '2025-09-27 08:00:26'),
(8, 'PAY_20250927080026_8220', 51900002, 52000102, 'payment_failed', 'Database error occurred', NULL, NULL, '2025-09-27 08:00:27');

-- --------------------------------------------------------

--
-- Stand-in structure for view `payment_overview`
-- (See below for the actual view)
--
CREATE TABLE `payment_overview` (
`userId` int(11)
,`userName` varchar(64)
,`user_balance` bigint(20)
,`mssv` int(11)
,`student_name` varchar(100)
,`class_name` varchar(50)
,`tuition_fee` bigint(20)
,`payment_status` enum('unpaid','paid','partial')
,`due_date` date
,`paid_amount` decimal(41,0)
,`remaining_amount` decimal(42,0)
);

-- --------------------------------------------------------

--
-- Table structure for table `schoolfee`
--

CREATE TABLE `schoolfee` (
  `mssv` int(11) NOT NULL,
  `hoTen` varchar(100) NOT NULL,
  `soTien` bigint(20) NOT NULL,
  `status` enum('unpaid','paid','partial') DEFAULT 'unpaid',
  `class_name` varchar(50) DEFAULT NULL,
  `due_date` date DEFAULT '2024-12-31',
  `description` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `schoolfee`
--

INSERT INTO `schoolfee` (`mssv`, `hoTen`, `soTien`, `status`, `class_name`, `due_date`, `description`, `created_at`, `updated_at`) VALUES
(52000101, 'Nguyễn Văn An', 5000000, 'unpaid', '12A1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000102, 'Trần Thị Bình', 5500000, 'unpaid', '12A1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000103, 'Lê Minh Cường', 6000000, 'unpaid', '12A2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000104, 'Phạm Thị Dung', 5200000, 'unpaid', '12A2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000105, 'Hoàng Văn Em', 5800000, 'unpaid', '12B1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000106, 'Nguyễn Thị Phượng', 5300000, 'unpaid', '12B1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000107, 'Trần Minh Giang', 5700000, 'unpaid', '12B2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000108, 'Lê Thị Hoa', 5400000, 'unpaid', '12B2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000109, 'Vũ Đức Khôi', 5600000, 'unpaid', '12C1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000110, 'Đỗ Thị Linh', 5100000, 'unpaid', '12C1', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000111, 'Nguyễn Minh Tuấn', 5350000, 'unpaid', '12C2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(52000112, 'Lê Thị Mai', 5250000, 'unpaid', '12C2', '2024-12-31', 'Học phí học kỳ 1 năm 2024-2025', '2025-09-27 08:00:19', '2025-09-27 08:00:19');

-- --------------------------------------------------------

--
-- Table structure for table `transactionhistory`
--

CREATE TABLE `transactionhistory` (
  `transactionHistoryCode` varchar(64) NOT NULL,
  `userId` int(11) NOT NULL,
  `mssv` int(11) NOT NULL,
  `studentName` varchar(100) DEFAULT NULL,
  `dayTrade` varchar(64) DEFAULT NULL,
  `transactionAmount` bigint(20) NOT NULL,
  `balanceAfterTransaction` bigint(20) DEFAULT NULL,
  `content` varchar(255) DEFAULT NULL,
  `status` enum('completed','failed','pending','cancelled') DEFAULT 'completed',
  `payment_method` varchar(50) DEFAULT 'balance',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `transactionprocessing`
--

CREATE TABLE `transactionprocessing` (
  `transactionProcessingCode` int(11) NOT NULL,
  `userId` int(11) NOT NULL,
  `mssv` int(11) NOT NULL,
  `transactionHistoryCode` varchar(64) DEFAULT NULL,
  `transactionTime` varchar(64) DEFAULT NULL,
  `status` enum('processing','completed','failed','cancelled') DEFAULT 'processing',
  `amount` bigint(20) DEFAULT NULL,
  `payment_method` varchar(50) DEFAULT 'balance',
  `error_message` text DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Stand-in structure for view `transaction_details`
-- (See below for the actual view)
--
CREATE TABLE `transaction_details` (
`transactionHistoryCode` varchar(64)
,`transaction_date` varchar(64)
,`payer` varchar(64)
,`studentName` varchar(100)
,`mssv` int(11)
,`class_name` varchar(50)
,`transactionAmount` bigint(20)
,`balanceAfterTransaction` bigint(20)
,`content` varchar(255)
,`status` enum('completed','failed','pending','cancelled')
,`payment_method` varchar(50)
,`created_at` timestamp
);

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `userId` int(11) NOT NULL,
  `userName` varchar(64) NOT NULL,
  `password` varchar(64) NOT NULL,
  `phone` varchar(64) DEFAULT NULL,
  `email` varchar(64) DEFAULT NULL,
  `balance` bigint(20) DEFAULT 0,
  `tradeHistoryCode` varchar(64) DEFAULT NULL,
  `status` enum('active','inactive') DEFAULT 'active',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`userId`, `userName`, `password`, `phone`, `email`, `balance`, `tradeHistoryCode`, `status`, `created_at`, `updated_at`) VALUES
(51900001, 'user1', '123456', '0398547674', 'user1@gmail.com', 50000000, 'TH1', 'active', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(51900002, 'user2', '123456', '0398547673', 'user2@gmail.com', 30000000, 'TH2', 'active', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(51900003, 'user3', '123456', '0398738812', 'user3@gmail.com', 40000000, 'TH3', 'active', '2025-09-27 08:00:19', '2025-09-27 08:00:19'),
(51900004, 'user4', '123456', '0322133257', 'user4@gmail.com', 25000000, 'TH4', 'active', '2025-09-27 08:00:19', '2025-09-27 08:00:19');

-- --------------------------------------------------------

--
-- Stand-in structure for view `user_statistics`
-- (See below for the actual view)
--
CREATE TABLE `user_statistics` (
`userId` int(11)
,`userName` varchar(64)
,`balance` bigint(20)
,`total_transactions` bigint(21)
,`total_paid` decimal(41,0)
,`students_paid_for` bigint(21)
,`last_transaction_date` timestamp
);

-- --------------------------------------------------------

--
-- Structure for view `payment_overview`
--
DROP TABLE IF EXISTS `payment_overview`;

CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`localhost` SQL SECURITY DEFINER VIEW `payment_overview`  AS SELECT `u`.`userId` AS `userId`, `u`.`userName` AS `userName`, `u`.`balance` AS `user_balance`, `s`.`mssv` AS `mssv`, `s`.`hoTen` AS `student_name`, `s`.`class_name` AS `class_name`, `s`.`soTien` AS `tuition_fee`, `s`.`status` AS `payment_status`, `s`.`due_date` AS `due_date`, coalesce(sum(case when `th`.`status` = 'completed' then `th`.`transactionAmount` else 0 end),0) AS `paid_amount`, `s`.`soTien`- coalesce(sum(case when `th`.`status` = 'completed' then `th`.`transactionAmount` else 0 end),0) AS `remaining_amount` FROM ((`users` `u` join `schoolfee` `s`) left join `transactionhistory` `th` on(`s`.`mssv` = `th`.`mssv` and `u`.`userId` = `th`.`userId` and `th`.`status` = 'completed')) GROUP BY `u`.`userId`, `u`.`userName`, `u`.`balance`, `s`.`mssv`, `s`.`hoTen`, `s`.`class_name`, `s`.`soTien`, `s`.`status`, `s`.`due_date` ;

-- --------------------------------------------------------

--
-- Structure for view `transaction_details`
--
DROP TABLE IF EXISTS `transaction_details`;

CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`localhost` SQL SECURITY DEFINER VIEW `transaction_details`  AS SELECT `th`.`transactionHistoryCode` AS `transactionHistoryCode`, `th`.`dayTrade` AS `transaction_date`, `u`.`userName` AS `payer`, `th`.`studentName` AS `studentName`, `th`.`mssv` AS `mssv`, `s`.`class_name` AS `class_name`, `th`.`transactionAmount` AS `transactionAmount`, `th`.`balanceAfterTransaction` AS `balanceAfterTransaction`, `th`.`content` AS `content`, `th`.`status` AS `status`, `th`.`payment_method` AS `payment_method`, `th`.`created_at` AS `created_at` FROM ((`transactionhistory` `th` join `users` `u` on(`th`.`userId` = `u`.`userId`)) left join `schoolfee` `s` on(`th`.`mssv` = `s`.`mssv`)) ORDER BY `th`.`created_at` DESC ;

-- --------------------------------------------------------

--
-- Structure for view `user_statistics`
--
DROP TABLE IF EXISTS `user_statistics`;

CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`localhost` SQL SECURITY DEFINER VIEW `user_statistics`  AS SELECT `u`.`userId` AS `userId`, `u`.`userName` AS `userName`, `u`.`balance` AS `balance`, count(`th`.`transactionHistoryCode`) AS `total_transactions`, coalesce(sum(case when `th`.`status` = 'completed' then `th`.`transactionAmount` else 0 end),0) AS `total_paid`, count(distinct `th`.`mssv`) AS `students_paid_for`, max(`th`.`created_at`) AS `last_transaction_date` FROM (`users` `u` left join `transactionhistory` `th` on(`u`.`userId` = `th`.`userId`)) GROUP BY `u`.`userId`, `u`.`userName`, `u`.`balance` ;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `otp_management`
--
ALTER TABLE `otp_management`
  ADD PRIMARY KEY (`otpId`),
  ADD KEY `idx_userId` (`userId`);

--
-- Indexes for table `payment_logs`
--
ALTER TABLE `payment_logs`
  ADD PRIMARY KEY (`log_id`),
  ADD KEY `idx_transaction_code` (`transaction_code`),
  ADD KEY `idx_user_id` (`user_id`),
  ADD KEY `idx_created_at` (`created_at`),
  ADD KEY `fk_log_student` (`student_id`);

--
-- Indexes for table `schoolfee`
--
ALTER TABLE `schoolfee`
  ADD PRIMARY KEY (`mssv`),
  ADD KEY `idx_schoolfee_status` (`status`),
  ADD KEY `idx_schoolfee_search` (`hoTen`,`mssv`);

--
-- Indexes for table `transactionhistory`
--
ALTER TABLE `transactionhistory`
  ADD PRIMARY KEY (`transactionHistoryCode`),
  ADD KEY `idx_userId` (`userId`),
  ADD KEY `idx_mssv` (`mssv`),
  ADD KEY `idx_status` (`status`),
  ADD KEY `idx_created_at` (`created_at`),
  ADD KEY `idx_transaction_user_date` (`userId`,`created_at`),
  ADD KEY `idx_transaction_student_status` (`mssv`,`status`);

--
-- Indexes for table `transactionprocessing`
--
ALTER TABLE `transactionprocessing`
  ADD PRIMARY KEY (`transactionProcessingCode`),
  ADD KEY `idx_userId` (`userId`),
  ADD KEY `idx_mssv` (`mssv`),
  ADD KEY `idx_status` (`status`),
  ADD KEY `fk_tp_history` (`transactionHistoryCode`),
  ADD KEY `idx_processing_status_time` (`status`,`created_at`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`userId`),
  ADD UNIQUE KEY `userName` (`userName`),
  ADD KEY `idx_users_status` (`status`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `otp_management`
--
ALTER TABLE `otp_management`
  MODIFY `otpId` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `payment_logs`
--
ALTER TABLE `payment_logs`
  MODIFY `log_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=9;

--
-- AUTO_INCREMENT for table `transactionprocessing`
--
ALTER TABLE `transactionprocessing`
  MODIFY `transactionProcessingCode` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `userId` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=51900005;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `otp_management`
--
ALTER TABLE `otp_management`
  ADD CONSTRAINT `fk_otp_user` FOREIGN KEY (`userId`) REFERENCES `users` (`userId`) ON DELETE CASCADE ON UPDATE CASCADE;

--
-- Constraints for table `payment_logs`
--
ALTER TABLE `payment_logs`
  ADD CONSTRAINT `fk_log_student` FOREIGN KEY (`student_id`) REFERENCES `schoolfee` (`mssv`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_log_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`userId`) ON DELETE CASCADE ON UPDATE CASCADE;

--
-- Constraints for table `transactionhistory`
--
ALTER TABLE `transactionhistory`
  ADD CONSTRAINT `fk_th_student` FOREIGN KEY (`mssv`) REFERENCES `schoolfee` (`mssv`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_th_user` FOREIGN KEY (`userId`) REFERENCES `users` (`userId`) ON DELETE CASCADE ON UPDATE CASCADE;

--
-- Constraints for table `transactionprocessing`
--
ALTER TABLE `transactionprocessing`
  ADD CONSTRAINT `fk_tp_history` FOREIGN KEY (`transactionHistoryCode`) REFERENCES `transactionhistory` (`transactionHistoryCode`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_tp_student` FOREIGN KEY (`mssv`) REFERENCES `schoolfee` (`mssv`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_tp_user` FOREIGN KEY (`userId`) REFERENCES `users` (`userId`) ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
