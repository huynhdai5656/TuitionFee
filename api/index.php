<?php
error_reporting(E_ALL);
ini_set('display_errors', 1);

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

// Handle preflight OPTIONS request
if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

// Database configuration
$host = 'localhost';
$dbname = 'user';
$username = 'root';
$password = '';

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $username, $password);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Database connection failed: ' . $e->getMessage()]);
    exit;
}

// Get the request URI and method
$request_uri = $_SERVER['REQUEST_URI'];
$path = parse_url($request_uri, PHP_URL_PATH);
$path_parts = explode('/', trim($path, '/'));

// Find the endpoint after 'api/index.php'
$endpoint = '';
$api_index = array_search('index.php', $path_parts);
if ($api_index !== false && isset($path_parts[$api_index + 1])) {
    $endpoint = $path_parts[$api_index + 1];
}

// Get request data
$input = json_decode(file_get_contents('php://input'), true);
$method = $_SERVER['REQUEST_METHOD'];

// Helper function to send email (mock)
function sendEmail($to, $subject, $message)
{
    // In a real application, you would send an actual email
    // For this demo, we'll just log it
    $log = date('Y-m-d H:i:s') . " - To: $to, Subject: $subject, Message: $message\n";
    file_put_contents('email_log.txt', $log, FILE_APPEND);
    return true;
}

function maskEmail($email)
{
    $at_pos = strpos($email, '@');
    if ($at_pos === false) return $email;

    $username = substr($email, 0, $at_pos);
    $domain = substr($email, $at_pos);

    if (strlen($username) <= 2) {
        return $username . '***' . $domain;
    } else {
        return substr($username, 0, 2) . '***' . $domain;
    }
}

try {
    switch ($endpoint) {
        case 'test':
            echo json_encode([
                'success' => true,
                'message' => 'API is working',
                'time' => date('Y-m-d H:i:s'),
                'endpoint' => $endpoint
            ]);
            break;

        case 'validateUser':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!$input || !isset($input['username']) || !isset($input['password'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Username and password required']);
                break;
            }

            $username = trim($input['username']);
            $password = trim($input['password']);

            // Validate user credentials
            $stmt = $pdo->prepare("SELECT userId, userName, balance, email, phone, status FROM users WHERE userName = ? AND password = ? AND status = 'active'");
            $stmt->execute([$username, $password]);
            $user = $stmt->fetch();

            if ($user) {
                echo json_encode([
                    'success' => true,
                    'message' => 'Login successful',
                    'user' => [
                        'userId' => $user['userId'],
                        'userName' => $user['userName'],
                        'balance' => $user['balance'],
                        'email' => $user['email'],
                        'phone' => $user['phone']
                    ]
                ]);
            } else {
                echo json_encode([
                    'success' => false,
                    'message' => 'Tên đăng nhập hoặc mật khẩu không đúng!'
                ]);
            }
            break;

        case 'getUserData':
            if (!isset($_GET['userId'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'userId required']);
                break;
            }

            $userId = (int)$_GET['userId'];
            $stmt = $pdo->prepare("SELECT userId, userName, balance, email, phone FROM users WHERE userId = ? AND status = 'active'");
            $stmt->execute([$userId]);
            $user = $stmt->fetch();

            if ($user) {
                echo json_encode([
                    'success' => true,
                    'data' => $user
                ]);
            } else {
                echo json_encode([
                    'success' => false,
                    'message' => 'User not found'
                ]);
            }
            break;

        case 'getStudent':
            if (!isset($_GET['mssv'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'MSSV required']);
                break;
            }

            $mssv = (int)$_GET['mssv'];
            $stmt = $pdo->prepare("
                SELECT 
                    mssv,
                    hoTen,
                    soTien,
                    status,
                    class_name,
                    due_date,
                    description
                FROM schoolfee
                WHERE mssv = ?
            ");
            $stmt->execute([$mssv]);
            $student = $stmt->fetch();

            if ($student) {
                if ($student['status'] === 'paid') {
                    echo json_encode([
                        'success' => false,
                        'message' => 'Học phí của sinh viên này đã được thanh toán',
                        'data' => $student
                    ]);
                } else {
                    echo json_encode([
                        'success' => true,
                        'data' => $student
                    ]);
                }
            } else {
                echo json_encode([
                    'success' => false,
                    'message' => 'Không tìm thấy thông tin sinh viên'
                ]);
            }
            break;


        case 'getTransactions':
            if (!isset($_GET['userId'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'User ID required']);
                break;
            }

            $userId = (int)$_GET['userId'];

            // Cleanup expired locks trước
            try {
                $cleanup = $pdo->prepare("CALL CleanupExpiredLocks()");
                $cleanup->execute();
            } catch (Exception $e) {
                error_log('Cleanup error: ' . $e->getMessage());
            }

            // Query để lấy cả completed và pending transactions
            $stmt = $pdo->prepare("
                -- Giao dịch đã hoàn thành từ transactionhistory
                SELECT 
                    th.transactionHistoryCode,
                    th.dayTrade,
                    th.transactionAmount,
                    th.balanceAfterTransaction,
                    th.content,
                    th.status,
                    th.payment_method,
                    th.created_at,
                    th.studentName,
                    th.mssv,
                    th.status as display_status,
                    NULL as lock_expires,
                    'completed' as transaction_type
                FROM transactionhistory th
                WHERE th.userId = ?

                UNION ALL

                -- Giao dịch đang pending từ transaction_locks
                SELECT 
                    CONCAT('PENDING_', tl.lock_id) as transactionHistoryCode,
                    DATE_FORMAT(tl.lock_time, '%d/%m/%Y %H:%i:%s') as dayTrade,
                    sf.soTien as transactionAmount,
                    NULL as balanceAfterTransaction,
                    CONCAT('Thanh toán học phí cho ', sf.hoTen, ' (', IFNULL(sf.class_name, ''), ') - MSSV: ', sf.mssv) as content,
                    'pending' as status,
                    'balance' as payment_method,
                    tl.lock_time as created_at,
                    sf.hoTen as studentName,
                    tl.mssv,
                    'pending' as display_status,
                    tl.expires_at as lock_expires,
                    'pending' as transaction_type
                FROM transaction_locks tl
                LEFT JOIN schoolfee sf ON tl.mssv = sf.mssv
                WHERE tl.userId = ? AND tl.status = 'active' AND tl.expires_at > NOW()

                ORDER BY created_at DESC
            ");
            $stmt->execute([$userId, $userId]);
            $transactions = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'data' => $transactions
            ]);
            break;

        case 'initiatePayment':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!isset($input['userId']) || !isset($input['mssv'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Missing required parameters']);
                break;
            }

            $userId = (int)$input['userId'];
            $mssv = (int)$input['mssv'];

            try {
                // Call InitiatePayment stored procedure
                $stmt = $pdo->prepare("CALL InitiatePayment(?, ?, @result, @transaction_code)");
                $stmt->execute([$userId, $mssv]);

                // Get the output parameters
                $result = $pdo->query("SELECT @result as result, @transaction_code as transaction_code")->fetch();

                if (strpos($result['result'], 'SUCCESS') === 0) {
                    // Get user email
                    $stmt = $pdo->prepare("SELECT email FROM users WHERE userId = ?");
                    $stmt->execute([$userId]);
                    $user = $stmt->fetch();

                    // Generate OTP using stored procedure GenerateOTP với 4 tham số
                    $stmt = $pdo->prepare("CALL GenerateOTP(?, ?, @result, @otp)");
                    $stmt->execute([$userId, $result['transaction_code']]);

                    // Get OTP result
                    $otpResult = $pdo->query("SELECT @otp as otp, @result as result")->fetch();

                    if (strpos($otpResult['result'], 'SUCCESS') === 0) {
                        // Send OTP via email
                        $otpCode = $otpResult['otp'];
                        $email = $user['email'];

                        // Get student info
                        $stmt = $pdo->prepare("SELECT hoTen, soTien, class_name FROM schoolfee WHERE mssv = ?");
                        $stmt->execute([$mssv]);
                        $student = $stmt->fetch();

                        // Send email with OTP
                        $emailSubject = "Mã OTP xác thực thanh toán học phí";
                        $emailBody = "Mã OTP của bạn là: {$otpCode}. Mã có hiệu lực trong 5 phút.\n\n";
                        $emailBody .= "Chi tiết thanh toán:\n";
                        $emailBody .= "Sinh viên: {$student['hoTen']}\n";
                        $emailBody .= "MSSV: {$mssv}\n";
                        $emailBody .= "Học phí: " . number_format($student['soTien']) . "đ\n";

                        sendEmail($email, $emailSubject, $emailBody);

                        // Mask email for security
                        $maskedEmail = maskEmail($email);

                        echo json_encode([
                            'success' => true,
                            'message' => 'Đã gửi mã OTP đến email của bạn',
                            'transaction_code' => $result['transaction_code'],
                            'email_masked' => $maskedEmail,
                            'student' => [
                                'mssv' => $mssv,
                                'hoTen' => $student['hoTen'],
                                'soTien' => $student['soTien'],
                                'class_name' => $student['class_name']
                            ]
                        ]);
                    } else {
                        echo json_encode([
                            'success' => false,
                            'message' => 'Không thể tạo mã OTP: ' . str_replace('ERROR: ', '', $otpResult['result'])
                        ]);
                    }
                } else {
                    echo json_encode([
                        'success' => false,
                        'message' => str_replace('ERROR: ', '', $result['result'])
                    ]);
                }
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Lỗi khởi tạo thanh toán: ' . $e->getMessage()
                ]);
            }
            break;
        case 'verifyPaymentOTP':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!isset($input['userId']) || !isset($input['otp']) || !isset($input['transactionCode']) || !isset($input['mssv'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Missing required parameters']);
                break;
            }

            $userId = (int)$input['userId'];
            $otp = $input['otp'];
            $transactionCode = $input['transactionCode'];
            $mssv = (int)$input['mssv'];

            try {
                // Call CompletePayment stored procedure
                $stmt = $pdo->prepare("CALL CompletePayment(?, ?, ?, ?, @result, @new_balance)");
                $stmt->execute([$userId, $transactionCode, $otp, $mssv]);

                // Get the output parameters
                $result = $pdo->query("SELECT @result as result, @new_balance as new_balance")->fetch();

                if (strpos($result['result'], 'SUCCESS') === 0) {
                    // Get user email for confirmation
                    $stmt = $pdo->prepare("SELECT email, userName FROM users WHERE userId = ?");
                    $stmt->execute([$userId]);
                    $user = $stmt->fetch();

                    // Get transaction details
                    $stmt = $pdo->prepare("
                            SELECT 
                                transactionHistoryCode, 
                                studentName, 
                                transactionAmount, 
                                balanceAfterTransaction,
                                content,
                                mssv
                            FROM transactionhistory 
                            WHERE transactionHistoryCode = ?
                        ");
                    $stmt->execute([$transactionCode]);
                    $transaction = $stmt->fetch();

                    // Send confirmation email
                    $emailSubject = "Xác nhận thanh toán học phí thành công";
                    $emailBody = "Kính gửi {$user['userName']},\n\n";
                    $emailBody .= "Giao dịch thanh toán học phí của bạn đã hoàn tất thành công.\n";
                    $emailBody .= "Mã giao dịch: {$transactionCode}\n";
                    $emailBody .= "Sinh viên: {$transaction['studentName']}\n";
                    $emailBody .= "Số tiền: " . number_format($transaction['transactionAmount']) . "₫\n";
                    $emailBody .= "Số dư còn lại: " . number_format($result['new_balance']) . "₫\n\n";
                    $emailBody .= "Cảm ơn bạn đã sử dụng hệ thống của chúng tôi!";

                    sendEmail($user['email'], $emailSubject, $emailBody);

                    echo json_encode([
                        'success' => true,
                        'message' => 'Thanh toán thành công',
                        'new_balance' => (int)$result['new_balance'],
                        'transaction' => [
                            'transactionHistoryCode' => $transaction['transactionHistoryCode'],
                            'studentName' => $transaction['studentName'],
                            'mssv' => $transaction['mssv'],
                            'transactionAmount' => $transaction['transactionAmount'],
                            'content' => $transaction['content'],
                            'balance_after' => $transaction['balanceAfterTransaction'],
                            'date' => date('Y-m-d H:i:s')
                        ]
                    ]);
                } else {
                    echo json_encode([
                        'success' => false,
                        'message' => str_replace('ERROR: ', '', $result['result'])
                    ]);
                }
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Xác thực thanh toán thất bại: ' . $e->getMessage()
                ]);
            }
            break;

        case 'topUpBalance':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!isset($input['userId']) || !isset($input['amount'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Missing required parameters']);
                break;
            }

            $userId = (int)$input['userId'];
            $amount = (int)$input['amount'];
            $description = $input['description'] ?? 'Nạp tiền vào tài khoản';

            try {
                // Call the stored procedure
                $stmt = $pdo->prepare("CALL TopUpBalance(?, ?, ?, @result, @new_balance)");
                $stmt->execute([$userId, $amount, $description]);

                // Get the output parameters
                $result = $pdo->query("SELECT @result as result, @new_balance as new_balance")->fetch();

                if (strpos($result['result'], 'SUCCESS') === 0) {
                    echo json_encode([
                        'success' => true,
                        'message' => 'Nạp tiền thành công',
                        'new_balance' => (int)$result['new_balance']
                    ]);
                } else {
                    echo json_encode([
                        'success' => false,
                        'message' => str_replace('ERROR: ', '', $result['result'])
                    ]);
                }
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Nạp tiền thất bại: ' . $e->getMessage()
                ]);
            }
            break;

        case 'getPendingTransactions':
            if (!isset($_GET['userId'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'User ID required']);
                break;
            }

            $userId = (int)$_GET['userId'];

            try {
                $stmt = $pdo->prepare("CALL GetPendingTransactions(?)");
                $stmt->execute([$userId]);
                $pendingTransactions = $stmt->fetchAll();

                echo json_encode([
                    'success' => true,
                    'data' => $pendingTransactions
                ]);
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Error getting pending transactions: ' . $e->getMessage()
                ]);
            }
            break;

        case 'cancelTransaction':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!isset($input['userId']) || !isset($input['mssv'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Missing required parameters']);
                break;
            }

            $userId = (int)$input['userId'];
            $mssv = (int)$input['mssv'];

            try {
                $stmt = $pdo->prepare("CALL CancelTransaction(?, ?, @result)");
                $stmt->execute([$userId, $mssv]);

                $result = $pdo->query("SELECT @result as result")->fetch();

                if (strpos($result['result'], 'SUCCESS') === 0) {
                    echo json_encode([
                        'success' => true,
                        'message' => 'Giao dịch đã được hủy thành công'
                    ]);
                } else {
                    echo json_encode([
                        'success' => false,
                        'message' => str_replace('ERROR: ', '', $result['result'])
                    ]);
                }
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Lỗi hủy giao dịch: ' . $e->getMessage()
                ]);
            }
            break;

        case 'cleanupExpiredLocks':
            try {
                $stmt = $pdo->prepare("CALL CleanupExpiredLocks()");
                $stmt->execute();

                echo json_encode([
                    'success' => true,
                    'message' => 'Cleaned up expired locks'
                ]);
            } catch (Exception $e) {
                echo json_encode([
                    'success' => false,
                    'message' => 'Error cleaning up: ' . $e->getMessage()
                ]);
            }
            break;

        case 'generateOTP':
            if ($method !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed']);
                break;
            }

            if (!isset($input['userId']) || !isset($input['mssv'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Missing required parameters']);
                break;
            }

            $userId = (int)$input['userId'];
            $mssv = (int)$input['mssv'];

            try {
                // Kiểm tra xem có transaction lock không
                $lockStmt = $pdo->prepare("
                    SELECT tl.*, sf.hoTen, sf.soTien, u.email 
                    FROM transaction_locks tl
                    LEFT JOIN schoolfee sf ON tl.mssv = sf.mssv
                    LEFT JOIN users u ON tl.userId = u.userId
                    WHERE tl.userId = ? AND tl.mssv = ? AND tl.status = 'active' AND tl.expires_at > NOW()
                ");
                $lockStmt->execute([$userId, $mssv]);
                $lock = $lockStmt->fetch();

                if (!$lock) {
                    echo json_encode(['success' => false, 'message' => 'No active transaction found']);
                    break;
                }

                // Tạo transaction code mới
                $transactionCode = 'PAY' . date('Ymd') . str_pad($userId, 5, '0', STR_PAD_LEFT) . str_pad(rand(1, 9999), 4, '0', STR_PAD_LEFT);

                // Generate OTP với 4 tham số như trong stored procedure: (userId, transactionCode, @result, @otp)
                $stmt = $pdo->prepare("CALL GenerateOTP(?, ?, @result, @otp)");
                $stmt->execute([$userId, $transactionCode]);

                $result = $pdo->query("SELECT @result as result, @otp as otp")->fetch();

                if (strpos($result['result'], 'SUCCESS') === 0) {
                    // Send email
                    $maskedEmail = maskEmail($lock['email']);
                    $subject = 'Mã OTP xác thực thanh toán học phí';
                    $message = "Mã OTP của bạn là: {$result['otp']}. Mã có hiệu lực trong 5 phút.\n\n";
                    $message .= "Chi tiết thanh toán:\n";
                    $message .= "Sinh viên: {$lock['hoTen']}\n";
                    $message .= "MSSV: {$mssv}\n";
                    $message .= "Học phí: " . number_format($lock['soTien']) . "đ";

                    sendEmail($lock['email'], $subject, $message);

                    echo json_encode([
                        'success' => true,
                        'message' => 'OTP đã được gửi',
                        'transaction_code' => $transactionCode,
                        'masked_email' => $maskedEmail,
                        'student_info' => [
                            'name' => $lock['hoTen'],
                            'mssv' => $mssv,
                            'amount' => $lock['soTien']
                        ]
                    ]);
                } else {
                    echo json_encode(['success' => false, 'message' => str_replace('ERROR: ', '', $result['result'])]);
                }
            } catch (Exception $e) {
                echo json_encode(['success' => false, 'message' => 'Lỗi tạo OTP: ' . $e->getMessage()]);
            }
            break;

        default:
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Endpoint not found',
                'requested_endpoint' => $endpoint,
                'available_endpoints' => [
                    'test',
                    'validateUser',
                    'getUserData',
                    'getStudent',
                    'getTransactions',
                    'initiatePayment',
                    'verifyPaymentOTP',
                    'topUpBalance',
                    'getPendingTransactions',
                    'cancelTransaction',
                    'cleanupExpiredLocks'
                ]
            ]);
            break;
    }
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Server error: ' . $e->getMessage()
    ]);
}
