let currentUser = null;
let currentUserData = null;
let currentUserId = null;
let currentTransaction = null;
let currentMssv = null;
let otpTimerInterval = null;
let resendTimerInterval = null;

// Biến global để lưu pending transactions
let pendingTransactions = [];

document.addEventListener('DOMContentLoaded', function () {
    // Check authentication
    const loggedInUser = localStorage.getItem('loggedInUser');
    const userId = localStorage.getItem('userId');

    if (!loggedInUser || !userId) {
        window.location.href = 'index.html';
        return;
    }

    currentUser = loggedInUser;
    currentUserId = parseInt(userId);

    initializeDashboard();
    setupEventListeners();
    setupNavigationHandlers();
    setupPaymentForm();
    setupOtpInputHandling();
    loadUserData();

    // Test API connection sau 3 giây (tùy chọn)
    setTimeout(async () => {
        try {
            const apiStatus = await testApiConnection();
            if (apiStatus) {
                console.log('API connection successful');
            } else {
                console.log('API connection failed');
            }
        } catch (error) {
            console.error('API test error:', error);
        }
    }, 3000);

    // Add window resize listener
    window.addEventListener('resize', handleWindowResize);

    // Create sidebar overlay for mobile
    createSidebarOverlay();

    // Enhanced OTP verification - ĐẢM BẢO CHỈ CÓ MỘT EVENT LISTENER
    const verifyOtpBtn = document.getElementById('verifyOtpBtn');
    if (verifyOtpBtn) {
        // Remove existing listeners
        verifyOtpBtn.replaceWith(verifyOtpBtn.cloneNode(true));
        
        // Add new listener
        document.getElementById('verifyOtpBtn').addEventListener('click', async function() {
            const otpValue = getOtpValue();
            
            console.log('Verify OTP clicked:', { otpValue, currentTransaction, currentMssv });
            
            if (otpValue.length !== 6) {
                showNotification('Vui lòng nhập đầy đủ mã OTP', 'warning');
                return;
            }
            
            if (!currentTransaction || !currentTransaction.code) {
                showNotification('Không tìm thấy thông tin giao dịch', 'error');
                console.error('Missing transaction info:', currentTransaction);
                return;
            }
            
            if (!currentMssv) {
                showNotification('Không tìm thấy thông tin sinh viên', 'error');
                console.error('Missing MSSV:', currentMssv);
                return;
            }
            
            this.disabled = true;
            this.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang xác thực...';
            
            try {
                const response = await fetch('api/index.php/verifyPaymentOTP', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        userId: currentUserId,
                        otp: otpValue,
                        transactionCode: currentTransaction.code,
                        mssv: currentMssv
                    })
                });
                
                const result = await response.json();
                console.log('OTP verification result:', result);
                
                if (result.success) {
                    closeOtpModal();
                    
                    // Update balance 
                    if (currentUserData && result.new_balance !== undefined) {
                        currentUserData.balance = result.new_balance;
                        updateUserInterface(currentUserData);
                    }
                    
                    // Show success receipt
                    showPaymentReceipt(result.transaction);
                    
                    // Reload transaction history
                    await loadTransactionHistory();
                    
                    // Reset payment form
                    resetPaymentForm();
                    
                    showNotification('Thanh toán học phí thành công!', 'success');
                } else {
                    showNotification(result.message, 'error');
                    
                    // Clear OTP on error
                    clearOtp();
                    
                    // Focus on first input
                    setTimeout(() => {
                        const firstInput = document.querySelector('.otp-input');
                        if (firstInput) {
                            firstInput.focus();
                        }
                    }, 100);
                }
            } catch (error) {
                console.error('Error verifying OTP:', error);
                showNotification('Lỗi xác thực OTP: ' + error.message, 'error');
            } finally {
                this.disabled = false;
                this.innerHTML = '<i class="fas fa-check"></i> Xác nhận';
            }
        });
    }

    const resendBtn = document.getElementById('resendOtp');
    if (resendBtn) {
        resendBtn.addEventListener('click', async function() {
            if (!currentTransaction || !currentMssv) {
                showNotification('Không tìm thấy thông tin giao dịch', 'error');
                return;
            }
            
            this.disabled = true;
            this.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang gửi...';
            
            try {
                // Resend OTP using continueTransaction logic
                const otpResponse = await fetch('api/index.php/generateOTP', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        userId: currentUserId,
                        mssv: currentMssv
                    })
                });
                
                const result = await otpResponse.json();
                
                if (result.success) {
                    // Update transaction code
                    currentTransaction.code = result.transaction_code;
                    
                    // Clear current OTP
                    clearOtp();
                    
                    // Restart timers
                    startOtpTimer();
                    startResendTimer();
                    
                    showNotification('Mã OTP mới đã được gửi', 'success');
                } else {
                    showNotification(result.message, 'error');
                }
            } catch (error) {
                console.error('Error resending OTP:', error);
                showNotification('Lỗi gửi lại mã OTP', 'error');
            } finally {
                this.innerHTML = 'Gửi lại mã';
            }
        });
    }

    // Start transaction countdown
    setTimeout(() => {
        startTransactionCountdown();
    }, 2000);
});

// Debug function để test kết nối API
async function testApiConnection() {
    const testUrls = [
        'api/index.php/test',
        './api/index.php/test',
        '/TuitionFee/api/index.php/test'
    ];

    console.log('=== Testing API Connection ===');

    for (const url of testUrls) {
        try {
            console.log(`Testing: ${url}`);
            const response = await fetch(url);
            const result = await response.json();
            console.log(`✅ ${url} - Success:`, result);
            return url.replace('/test', ''); // Return base URL
        } catch (error) {
            console.log(`❌ ${url} - Error:`, error);
        }
    }

    console.log('❌ All API endpoints failed');
    return null;
}

function initializeDashboard() {
    document.getElementById('userName').textContent = currentUser;

    // Set page title
    document.getElementById('pageTitle').textContent = 'Trang chủ';

    // Show dashboard section by default
    showSection('dashboard');
}

// Thêm hàm updateUserInterface này
function updateUserInterface(userData) {
    // Update user name display
    document.getElementById('userName').textContent = userData.userName;
    document.getElementById('profileName').textContent = userData.userName;

    // Update email and phone
    document.getElementById('profileEmail').textContent = userData.email;
    document.getElementById('profilePhone').textContent = userData.phone;

    // Update balance displays
    const formattedBalance = formatCurrency(userData.balance);
    document.getElementById('accountBalance').textContent = formattedBalance;
    document.getElementById('profileBalance').textContent = formattedBalance;
    document.getElementById('summaryBalance').textContent = formattedBalance;
    document.getElementById('remainingBalance').textContent = formattedBalance;

    // Update payer information in payment form
    document.getElementById('payerName').value = userData.userName;
    document.getElementById('payerPhone').value = userData.phone;
    document.getElementById('payerEmail').value = userData.email;
    document.getElementById('payerBalance').value = formattedBalance;

    // Store current balance for calculations
    currentUserData = userData;
}

// Thêm hàm updateRemainingBalance
function updateRemainingBalance() {
    if (!currentUserData) return;

    const tuitionAmountStr = document.getElementById('tuitionAmount').value;
    const tuitionAmount = parseInt(tuitionAmountStr.replace(/[^\d]/g, '')) || 0;
    const currentBalance = currentUserData.balance;
    const remainingBalance = currentBalance - tuitionAmount;

    const remainingElement = document.getElementById('remainingBalance');
    remainingElement.textContent = formatCurrency(remainingBalance);

    // Update color based on balance
    if (remainingBalance < 0) {
        remainingElement.style.color = '#f44336'; // Red for negative
        remainingElement.parentElement.classList.add('insufficient-balance');
    } else {
        remainingElement.style.color = '#4caf50'; // Green for positive
        remainingElement.parentElement.classList.remove('insufficient-balance');
    }

    // Update current MSSV for payment processing
    const studentId = document.getElementById('studentId').value.trim();
    if (studentId) {
        currentMssv = parseInt(studentId);
    }
}

function setupEventListeners() {
    // Payment form submission
    const paymentForm = document.getElementById('paymentForm');
    if (paymentForm) {
        paymentForm.addEventListener('submit', function (e) {
            e.preventDefault();
            initiatePayment();
        });
    }

    // Find student button
    const findStudentBtn = document.getElementById('findStudentBtn');
    if (findStudentBtn) {
        findStudentBtn.addEventListener('click', findStudent);
    }

    // Student ID input - also search on Enter
    const studentIdInput = document.getElementById('studentId');
    if (studentIdInput) {
        studentIdInput.addEventListener('keypress', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                findStudent();
            }
        });

        studentIdInput.addEventListener('input', function () {
            // Reset student fields when MSSV changes
            resetStudentFields();
        });
    }

    // Agreement checkbox
    const agreeTerms = document.getElementById('agreeTerms');
    if (agreeTerms) {
        agreeTerms.addEventListener('change', function () {
            document.getElementById('paymentSubmitBtn').disabled = !this.checked ||
                document.getElementById('studentName').value.trim() === '';
        });
    }

    // OTP verification button
    const verifyOtpBtn = document.getElementById('verifyOtpBtn');
    if (verifyOtpBtn) {
        verifyOtpBtn.addEventListener('click', verifyOtp);
    }

    // OTP inputs
    const otpInputs = document.querySelectorAll('.otp-input');
    otpInputs.forEach(input => {
        input.addEventListener('input', function () {
            if (this.value.length === 1) {
                const nextIndex = parseInt(this.dataset.index) + 1;
                const nextInput = document.querySelector(`.otp-input[data-index="${nextIndex}"]`);
                if (nextInput) {
                    nextInput.focus();
                }

                checkOtpComplete();
            }
        });

        input.addEventListener('keydown', function (e) {
            if (e.key === 'Backspace' && this.value === '') {
                const prevIndex = parseInt(this.dataset.index) - 1;
                const prevInput = document.querySelector(`.otp-input[data-index="${prevIndex}"]`);
                if (prevInput) {
                    prevInput.focus();
                }
            }
        });
    });
}

function setupNavigationHandlers() {
    document.querySelectorAll('nav a').forEach(link => {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            const section = this.getAttribute('href').substring(1);
            showSection(section);
        });
    });
}

function setupPaymentForm() {
    // Reset form fields
    document.getElementById('studentId').value = '';
    document.getElementById('studentName').value = '';
    document.getElementById('studentClass').value = '';
    document.getElementById('tuitionAmount').value = '';
    document.getElementById('agreeTerms').checked = false;
    document.getElementById('paymentSubmitBtn').disabled = true;

    // Reset summary
    document.getElementById('summaryAmount').textContent = '0₫';
    document.getElementById('remainingBalance').textContent = document.getElementById('summaryBalance').textContent;
}

// Thay thế hàm loadUserData hiện tại

async function loadUserData() {
    try {
        const response = await fetch(`api/index.php/getUserData?userId=${currentUserId}`);

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const result = await response.json();

        if (result.success) {
            currentUserData = result.data;
            updateUserInterface(currentUserData);

            // Load transaction history và pending transactions
            await Promise.all([
                loadTransactionHistory(),
                loadPendingTransactions()
            ]);
        } else {
            showNotification('Không thể tải thông tin người dùng: ' + result.message, 'error');
        }
    } catch (error) {
        console.error('Error loading user data:', error);
        showNotification(`Lỗi kết nối đến máy chủ: ${error.message}`, 'error');

        // Thêm hướng dẫn debug cho user
        setTimeout(() => {
            showNotification('Vui lòng kiểm tra:\n1. XAMPP Control Panel\n2. Apache đang chạy\n3. MySQL đang chạy\n4. Mở Console (F12) để xem lỗi chi tiết', 'warning');
        }, 2000);
    }
}

// Hàm load pending transactions
async function loadPendingTransactions() {
    try {
        const response = await fetch(`api/index.php/getPendingTransactions?userId=${currentUserId}`);
        const result = await response.json();

        if (result.success) {
            pendingTransactions = result.data;
            updatePendingTransactionsDisplay();
        }
    } catch (error) {
        console.error('Error loading pending transactions:', error);
    }
}

// Hiển thị pending transactions
function updatePendingTransactionsDisplay() {
    if (pendingTransactions.length > 0) {
        showPendingTransactionsModal();
    }
}

// Modal hiển thị giao dịch đang chờ
function showPendingTransactionsModal() {
    const modal = document.createElement('div');
    modal.className = 'modal pending-modal';
    modal.id = 'pendingTransactionsModal';

    let transactionsList = '';
    pendingTransactions.forEach(tx => {
        const timeRemaining = Math.max(0, tx.seconds_remaining);
        const minutes = Math.floor(timeRemaining / 60);
        const seconds = timeRemaining % 60;

        transactionsList += `
            <div class="pending-transaction-item">
                <div class="pending-tx-info">
                    <h4>${tx.studentName} (MSSV: ${tx.mssv})</h4>
                    <p>Số tiền: ${formatCurrency(tx.amount)}</p>
                    <p>Lớp: ${tx.class_name || 'N/A'}</p>
                    <p class="time-remaining ${timeRemaining < 60 ? 'urgent' : ''}">
                        Hết hạn sau: ${minutes}:${String(seconds).padStart(2, '0')}
                    </p>
                </div>
                <div class="pending-tx-actions">
                    <button class="btn btn-outline btn-sm" onclick="cancelPendingTransaction(${tx.mssv})">
                        <i class="fas fa-times"></i> Hủy
                    </button>
                    <button class="btn btn-primary btn-sm" onclick="continuePendingTransaction(${tx.mssv})">
                        <i class="fas fa-play"></i> Tiếp tục
                    </button>
                </div>
            </div>
        `;
    });

    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2><i class="fas fa-clock"></i> Giao dịch đang chờ xử lý</h2>
                <button class="modal-close" onclick="document.getElementById('pendingTransactionsModal').remove()">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="modal-body">
                <p>Bạn có ${pendingTransactions.length} giao dịch đang chờ xử lý:</p>
                <div class="pending-transactions-list">
                    ${transactionsList}
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-outline" onclick="document.getElementById('pendingTransactionsModal').remove()">
                    <i class="fas fa-times"></i> Đóng
                </button>
                <button class="btn btn-secondary" onclick="cancelAllPendingTransactions()">
                    <i class="fas fa-trash"></i> Hủy tất cả
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
}

// Hủy giao dịch pending
async function cancelPendingTransaction(mssv) {
    try {
        const response = await fetch('api/index.php/cancelTransaction', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: currentUserId,
                mssv: mssv
            })
        });

        const result = await response.json();

        if (result.success) {
            showNotification('Giao dịch đã được hủy', 'success');

            // Cập nhật lại danh sách pending transactions
            await loadPendingTransactions();

            // Nếu không còn pending nào thì đóng modal
            if (pendingTransactions.length === 0) {
                const modal = document.getElementById('pendingTransactionsModal');
                if (modal) {
                    modal.remove();
                }
            } else {
                // Cập nhật lại modal
                const modal = document.getElementById('pendingTransactionsModal');
                if (modal) {
                    modal.remove();
                    showPendingTransactionsModal();
                }
            }
        } else {
            showNotification(result.message, 'error');
        }
    } catch (error) {
        console.error('Error cancelling transaction:', error);
        showNotification('Lỗi hủy giao dịch', 'error');
    }
}

// Tiếp tục giao dịch pending
function continuePendingTransaction(mssv) {
    // Đóng modal pending
    const modal = document.getElementById('pendingTransactionsModal');
    if (modal) {
        modal.remove();
    }

    // Chuyển sang tab thanh toán
    showSection('payment');

    // Điền MSSV và tìm sinh viên
    document.getElementById('studentId').value = mssv;
    findStudent();
}

// Hủy tất cả giao dịch pending
async function cancelAllPendingTransactions() {
    if (!confirm('Bạn có chắc chắn muốn hủy tất cả giao dịch đang chờ?')) {
        return;
    }

    for (const tx of pendingTransactions) {
        await cancelPendingTransaction(tx.mssv);
    }
}

// Cập nhật hàm loadTransactionHistory
async function loadTransactionHistory() {
    try {
        const response = await fetch(`api/index.php/getTransactions?userId=${currentUserId}`);
        const result = await response.json();

        if (result.success) {
            currentTransactions = result.data; // Lưu vào biến global
            updateTransactionDisplay(result.data);
        }
    } catch (error) {
        console.error('Error loading transactions:', error);
    }
}

function updateTransactionDisplay(transactions) {
    // Count total transactions (chỉ tính completed)
    const completedTransactions = transactions.filter(tx => tx.status === 'completed');
    document.getElementById('totalTransactions').textContent = completedTransactions.length;

    // Calculate total paid (chỉ tính completed)
    let totalPaid = 0;
    completedTransactions.forEach(tx => {
        if (tx.payment_method === 'balance') {
            totalPaid += parseInt(tx.transactionAmount || 0);
        }
    });
    document.getElementById('totalPaid').textContent = formatCurrency(totalPaid);

    // Update recent transactions on dashboard (bao gồm cả pending)
    const recentTxList = document.getElementById('recentTransactionsList');
    if (recentTxList) {
        recentTxList.innerHTML = '';

        const recent = transactions.slice(0, 8); // Tăng số lượng để có thể thấy pending
        if (recent.length === 0) {
            recentTxList.innerHTML = '<div class="empty-state">Chưa có giao dịch nào</div>';
        } else {
            recent.forEach(tx => {
                const txItem = document.createElement('div');
                const displayStatus = tx.display_status || tx.status;
                txItem.className = `transaction-item ${displayStatus}`;
                
                // Icon khác nhau cho pending và completed
                let icon = 'fas fa-credit-card';
                if (displayStatus === 'pending') {
                    icon = 'fas fa-clock';
                } else if (tx.payment_method === 'deposit') {
                    icon = 'fas fa-wallet';
                }
                
                txItem.innerHTML = `
                    <div class="tx-icon">
                        <i class="${icon}"></i>
                    </div>
                    <div class="tx-info">
                        <div class="tx-title">${tx.content || 'Giao dịch'}</div>
                        <div class="tx-time">${formatDate(tx.created_at || tx.dayTrade)}</div>
                        ${displayStatus === 'pending' ? '<div class="tx-status pending">Đang chờ xử lý</div>' : ''}
                    </div>
                    <div class="tx-amount ${tx.payment_method === 'deposit' ? 'positive' : 'negative'}">
                        ${displayStatus === 'pending' ? 'Chờ xử lý' : 
                          (tx.payment_method === 'deposit' ? '+' : '-') + formatCurrency(tx.transactionAmount)}
                    </div>
                `;
                recentTxList.appendChild(txItem);
            });
        }
    }

    // Update transactions table with cancel buttons
    const txTableBody = document.getElementById('transactionsTableBody');
    if (txTableBody) {
        txTableBody.innerHTML = '';

        if (transactions.length === 0) {
            const emptyRow = document.createElement('tr');
            emptyRow.innerHTML = '<td colspan="6" class="no-data">Chưa có giao dịch nào</td>';
            txTableBody.appendChild(emptyRow);
        } else {
            transactions.forEach(tx => {
                const row = document.createElement('tr');
                const displayStatus = tx.display_status || tx.status;
                row.className = displayStatus;
                
                // Tạo nút hành động dựa trên trạng thái
                let actionButtons = '';
                
                if (displayStatus === 'pending' && tx.mssv) {
                    // Tính thời gian còn lại
                    let timeRemaining = '';
                    if (tx.lock_expires) {
                        const now = new Date();
                        const expires = new Date(tx.lock_expires);
                        const diff = expires - now;
                        if (diff > 0) {
                            const minutes = Math.floor(diff / 60000);
                            const seconds = Math.floor((diff % 60000) / 1000);
                            timeRemaining = `${minutes}:${String(seconds).padStart(2, '0')}`;
                        }
                    }
                    
                    actionButtons = `
                        <div class="transaction-actions">
                            <button class="btn btn-sm btn-danger" onclick="cancelTransactionFromHistory(${tx.mssv})" title="Hủy giao dịch">
                                <i class="fas fa-times"></i> Hủy
                            </button>
                            <button class="btn btn-sm btn-primary" onclick="continueTransactionFromHistory(${tx.mssv})" title="Tiếp tục thanh toán">
                                <i class="fas fa-play"></i> Tiếp tục
                            </button>
                            ${timeRemaining ? `<div class="time-remaining">${timeRemaining}</div>` : ''}
                        </div>
                    `;
                } else if (displayStatus === 'completed') {
                    actionButtons = `
                        <button class="btn btn-sm btn-outline" onclick="showTransactionDetails('${tx.transactionHistoryCode}')" title="Xem chi tiết">
                            <i class="fas fa-eye"></i> Chi tiết
                        </button>
                    `;
                }

                // Format số tiền cho pending transactions
                let amountDisplay = formatCurrency(tx.transactionAmount);
                if (displayStatus === 'pending') {
                    amountDisplay = `<span class="pending-amount">${amountDisplay} (Chờ xử lý)</span>`;
                }

                row.innerHTML = `
                    <td>${tx.transactionHistoryCode}</td>
                    <td>${formatDate(tx.dayTrade)}</td>
                    <td>${tx.content}</td>
                    <td>${amountDisplay}</td>
                    <td>
                        <span class="status-badge ${displayStatus}">
                            ${translateStatus(displayStatus)}
                        </span>
                    </td>
                    <td class="action-column">
                        ${actionButtons}
                    </td>
                `;
                txTableBody.appendChild(row);
            });
        }
    }
}

// Hàm hủy giao dịch từ lịch sử
async function cancelTransactionFromHistory(mssv) {
    if (!confirm('Bạn có chắc chắn muốn hủy giao dịch này?')) {
        return;
    }

    try {
        const response = await fetch('api/index.php/cancelTransaction', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: currentUserId,
                mssv: mssv
            })
        });

        const result = await response.json();

        if (result.success) {
            showNotification('Giao dịch đã được hủy thành công', 'success');

            // Reload lại lịch sử giao dịch
            await loadTransactionHistory();
            await loadUserData(); // Refresh user data
        } else {
            showNotification(result.message, 'error');
        }
    } catch (error) {
        console.error('Error cancelling transaction:', error);
        showNotification('Lỗi hủy giao dịch: ' + error.message, 'error');
    }
}

// Hàm tiếp tục giao dịch từ lịch sử
async function continueTransactionFromHistory(mssv) {
    try {
        console.log('Continue transaction for MSSV:', mssv);
        
        // Lấy thông tin sinh viên trước
        const studentResponse = await fetch(`api/index.php/getStudent?mssv=${mssv}`);
        const studentResult = await studentResponse.json();
        
        if (!studentResult.success) {
            showNotification('Không tìm thấy thông tin sinh viên', 'error');
            return;
        }
        
        const student = studentResult.data;
        
        // Kiểm tra số dư
        if (currentUserData.balance < student.soTien) {
            showNotification('Số dư không đủ để thanh toán', 'error');
            return;
        }
        
        // Tạo OTP cho giao dịch tiếp tục
        showNotification('Đang tạo mã OTP...', 'info');
        
        const otpResponse = await fetch('api/index.php/generateOTP', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: currentUserId,
                mssv: mssv
            })
        });
        
        const otpResult = await otpResponse.json();
        console.log('OTP generation result:', otpResult);
        
        if (otpResult.success) {
            // Store current transaction info
            currentTransaction = {
                code: otpResult.transaction_code,
                studentInfo: otpResult.student_info
            };
            currentMssv = mssv;
            
            console.log('Current transaction set:', currentTransaction);
            
            // Hiển thị modal OTP
            showOtpModal(otpResult.transaction_code, otpResult.masked_email, otpResult.student_info);
            showNotification('Mã OTP đã được gửi đến email của bạn', 'success');
        } else {
            showNotification(otpResult.message, 'error');
            console.error('OTP generation failed:', otpResult);
        }
        
    } catch (error) {
        console.error('Error continuing transaction:', error);
        showNotification('Lỗi tiếp tục giao dịch: ' + error.message, 'error');
    }
}

// Hàm xem chi tiết giao dịch
function showTransactionDetails(transactionCode) {
    // Tạo modal hiển thị chi tiết giao dịch
    const modal = document.createElement('div');
    modal.className = 'modal transaction-detail-modal';
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2><i class="fas fa-receipt"></i> Chi tiết giao dịch</h2>
                <button class="modal-close" onclick="this.closest('.modal').remove()">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="modal-body">
                <p>Mã giao dịch: <strong>${transactionCode}</strong></p>
                <p>Đang tải thông tin...</p>
            </div>
            <div class="modal-footer">
                <button class="btn btn-outline" onclick="this.closest('.modal').remove()">
                    <i class="fas fa-times"></i> Đóng
                </button>
            </div>
        </div>
    `;

    modal.style.display = 'flex';
    document.body.appendChild(modal);
}

// Hàm dịch trạng thái
function translateStatus(status) {
    const statusMap = {
        'completed': 'Hoàn thành',
        'pending': 'Đang chờ xử lý',
        'failed': 'Thất bại',
        'cancelled': 'Đã hủy',
        'expired': 'Đã hết hạn'
    };
    return statusMap[status] || status;
}

// Thay thế hàm findStudent hiện tại bằng hàm này

async function findStudent() {
    const studentId = document.getElementById('studentId').value.trim();
    if (!studentId) {
        showNotification('Vui lòng nhập MSSV', 'warning');
        return;
    }

    // Kiểm tra xem có pending transaction cho MSSV này không
    const hasPending = pendingTransactions.some(tx => tx.mssv == studentId);
    if (hasPending) {
        showNotification('MSSV này đang có giao dịch chờ xử lý. Vui lòng hủy hoặc hoàn tất giao dịch trước.', 'warning');
        return;
    }

    const findBtn = document.getElementById('findStudentBtn');
    findBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    findBtn.disabled = true;

    try {
        const response = await fetch(`api/index.php/getStudent?mssv=${studentId}`);

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const result = await response.json();

        if (result.success) {
            const student = result.data;

            // Populate student information
            document.getElementById('studentName').value = student.hoTen;
            document.getElementById('studentClass').value = student.class_name || '';
            document.getElementById('tuitionAmount').value = formatCurrency(student.soTien);
            document.getElementById('summaryAmount').textContent = formatCurrency(student.soTien);

            // Update remaining balance calculation
            updateRemainingBalance();

            // Enable agreement checkbox if student found
            document.getElementById('agreeTerms').disabled = false;

            showNotification('Tìm thấy thông tin sinh viên', 'success');
        } else {
            resetStudentFields();
            showNotification(result.message, 'error');
        }
    } catch (error) {
        console.error('Error finding student:', error);
        showNotification(`Lỗi kết nối đến máy chủ: ${error.message}`, 'error');
        resetStudentFields();
    } finally {
        findBtn.innerHTML = '<i class="fas fa-search"></i>';
        findBtn.disabled = false;
    }
}

function resetStudentFields() {
    document.getElementById('studentName').value = '';
    document.getElementById('studentClass').value = '';
    document.getElementById('tuitionAmount').value = '';
    document.getElementById('summaryAmount').textContent = '0₫';
    document.getElementById('remainingBalance').textContent = document.getElementById('summaryBalance').textContent;
    document.getElementById('paymentSubmitBtn').disabled = true;
    currentMssv = null;
}

async function initiatePayment() {
    if (!currentMssv) {
        showNotification('Vui lòng chọn sinh viên trước', 'warning');
        return;
    }

    const submitBtn = document.getElementById('paymentSubmitBtn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang xử lý...';

    try {
        const response = await fetch('api/index.php/initiatePayment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: currentUserId,
                mssv: currentMssv
            })
        });

        const result = await response.json();

        if (result.success) {
            // Store transaction info
            currentTransaction = {
                code: result.transaction_code,
                studentInfo: result.student
            };

            // Show OTP modal
            showOtpModal(result.transaction_code, result.email_masked, result.student);
            showNotification('Mã OTP đã được gửi đến email của bạn', 'success');
        } else {
            showNotification(result.message, 'error');
        }
    } catch (error) {
        console.error('Error initiating payment:', error);
        showNotification('Lỗi khởi tạo thanh toán: ' + error.message, 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="fas fa-credit-card"></i> Xác nhận thanh toán';
    }
}

function openOtpModal() {
    const modal = document.getElementById('otpModal');
    modal.style.display = 'flex';

    // Clear previous OTP inputs
    document.querySelectorAll('.otp-input').forEach(input => {
        input.value = '';
    });

    // Focus on first input
    document.querySelector('.otp-input[data-index="1"]').focus();
}

function closeOtpModal() {
    const modal = document.getElementById('otpModal');
    modal.style.display = 'none';
    modal.classList.remove('show');

    // Clear timers
    if (otpTimerInterval) {
        clearInterval(otpTimerInterval);
    }
    if (resendTimerInterval) {
        clearInterval(resendTimerInterval);
    }

    // Clear OTP
    clearOtp();

    // Clear transaction
    currentTransaction = null;
}

function setupOtpInputHandling() {
    document.querySelectorAll('.otp-input').forEach(input => {
        const newInput = input.cloneNode(true);
        input.parentNode.replaceChild(newInput, input);
    });
    
    // Thiết lập lại event listeners
    const otpInputs = document.querySelectorAll('.otp-input');
    
    otpInputs.forEach((input, index) => {
        // Xử lý paste
        input.addEventListener('paste', function(e) {
            e.preventDefault();
            const pasteData = e.clipboardData.getData('text');
            const numbers = pasteData.replace(/\D/g, '').slice(0, 6);
            
            if (numbers.length > 0) {
                // Clear tất cả ô trước
                otpInputs.forEach(inp => {
                    inp.value = '';
                    inp.classList.remove('filled');
                });
                
                // Điền các số
                numbers.split('').forEach((num, i) => {
                    if (otpInputs[i]) {
                        otpInputs[i].value = num;
                        otpInputs[i].classList.add('filled');
                    }
                });
                
                // Focus vào ô cuối
                const lastIndex = Math.min(numbers.length - 1, otpInputs.length - 1);
                if (otpInputs[lastIndex]) {
                    otpInputs[lastIndex].focus();
                }
                
                checkOtpComplete();
            }
        });
        
        // Xử lý input
        input.addEventListener('input', function(e) {
            let value = e.target.value.replace(/\D/g, '');
            
            if (value.length > 1) {
                value = value.charAt(0);
            }
            
            e.target.value = value;
            
            if (value) {
                e.target.classList.add('filled');
                // Chuyển sang ô tiếp theo
                if (index < otpInputs.length - 1 && otpInputs[index + 1]) {
                    otpInputs[index + 1].focus();
                }
            } else {
                e.target.classList.remove('filled');
            }
            
            checkOtpComplete();
        });
        
        // Xử lý keydown
        input.addEventListener('keydown', function(e) {
            // Chỉ cho phép số và các phím điều khiển
            const allowedKeys = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight'];
            const isNumber = /^[0-9]$/.test(e.key);
            
            if (!isNumber && !allowedKeys.includes(e.key)) {
                e.preventDefault();
                return;
            }
            
            // Xử lý Backspace
            if (e.key === 'Backspace') {
                if (!e.target.value && index > 0) {
                    otpInputs[index - 1].focus();
                    otpInputs[index - 1].value = '';
                    otpInputs[index - 1].classList.remove('filled');
                }
                checkOtpComplete();
            }
            
            // Xử lý phím mũi tên
            if (e.key === 'ArrowLeft' && index > 0) {
                e.preventDefault();
                otpInputs[index - 1].focus();
            }
            if (e.key === 'ArrowRight' && index < otpInputs.length - 1) {
                e.preventDefault();
                otpInputs[index + 1].focus();
            }
        });
        
        // Focus handler
        input.addEventListener('focus', function() {
            this.select();
        });
    });
}
// Hàm kiểm tra OTP hoàn tất
function checkOtpComplete() {
    const otpInputs = document.querySelectorAll('.otp-input');
    const verifyBtn = document.getElementById('verifyOtpBtn');

    let isComplete = true;
    otpInputs.forEach(input => {
        if (!input.value) {
            isComplete = false;
        }
    });

    if (verifyBtn) {
        verifyBtn.disabled = !isComplete;
        if (isComplete) {
            verifyBtn.classList.add('btn-success');
        } else {
            verifyBtn.classList.remove('btn-success');
        }
    }
}

// Hàm lấy giá trị OTP
function getOtpValue() {
    const otpInputs = document.querySelectorAll('.otp-input');
    return Array.from(otpInputs).map(input => input.value).join('');
}

// Hàm clear OTP
function clearOtp() {
    const otpInputs = document.querySelectorAll('.otp-input');
    otpInputs.forEach(input => {
        input.value = '';
        input.classList.remove('filled');
    });
    checkOtpComplete();
}

// Cập nhật sidebar toggle functionality
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const mainContent = document.querySelector('.main-content');
    const overlay = document.querySelector('.sidebar-overlay') || createSidebarOverlay();

    if (window.innerWidth <= 1024) {
        // Mobile/tablet behavior
        sidebar.classList.toggle('open');
        overlay.classList.toggle('show');
        document.body.style.overflow = sidebar.classList.contains('open') ? 'hidden' : '';
    } else {
        // Desktop behavior
        sidebar.classList.toggle('collapsed');
        mainContent.classList.toggle('expanded');
    }
}

// Tạo overlay cho mobile
function createSidebarOverlay() {
    let overlay = document.querySelector('.sidebar-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'sidebar-overlay';
        overlay.addEventListener('click', closeSidebar);
        document.body.appendChild(overlay);
    }
    return overlay;
}

// Đóng sidebar (dành cho mobile)
function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.querySelector('.sidebar-overlay');

    sidebar.classList.remove('open');
    if (overlay) {
        overlay.classList.remove('show');
    }
    document.body.style.overflow = '';
}

// Xử lý resize window
function handleWindowResize() {
    const sidebar = document.getElementById('sidebar');
    const mainContent = document.querySelector('.main-content');
    const overlay = document.querySelector('.sidebar-overlay');

    if (window.innerWidth > 1024) {
        // Desktop mode
        sidebar.classList.remove('open');
        if (overlay) {
            overlay.classList.remove('show');
        }
        document.body.style.overflow = '';
    } else {
        // Mobile/tablet mode
        sidebar.classList.remove('collapsed');
        mainContent.classList.remove('expanded');
    }
}

function showOtpModal(transactionCode, maskedEmail, studentInfo) {
    console.log('Showing OTP modal:', { transactionCode, maskedEmail, studentInfo });
    
    const modal = document.getElementById('otpModal');
    const emailSpan = document.getElementById('otpEmail');
    
    if (!modal) {
        console.error('OTP modal not found!');
        return;
    }
    
    if (emailSpan) {
        emailSpan.textContent = maskedEmail || 'email đã đăng ký';
    }
    
    // Clear previous OTP
    clearOtp();
    
    // Store transaction info globally
    currentTransaction = {
        code: transactionCode,
        studentInfo: studentInfo
    };
    
    console.log('Current transaction set:', currentTransaction);
    console.log('Current MSSV:', currentMssv);
    
    // Show modal
    modal.style.display = 'flex';
    modal.classList.add('show');
    
    // Setup OTP input handling
    setupOtpInputHandling();
    
    // Focus on first input after a short delay
    setTimeout(() => {
        const firstInput = document.querySelector('.otp-input');
        if (firstInput) {
            firstInput.focus();
            console.log('Focused on first OTP input');
        }
    }, 200);
    
    // Start timers
    startOtpTimer();
    startResendTimer();
    
    console.log('OTP modal displayed successfully');
}

// Cập nhật hàm closeOtpModal
function closeOtpModal() {
    const modal = document.getElementById('otpModal');
    modal.style.display = 'none';
    modal.classList.remove('show');

    // Clear timers
    if (otpTimerInterval) {
        clearInterval(otpTimerInterval);
    }
    if (resendTimerInterval) {
        clearInterval(resendTimerInterval);
    }

    // Clear OTP
    clearOtp();

    // Clear transaction
    currentTransaction = null;
}

// Thêm hàm resetPaymentForm
function resetPaymentForm() {
    document.getElementById('studentId').value = '';
    document.getElementById('studentName').value = '';
    document.getElementById('studentClass').value = '';
    document.getElementById('tuitionAmount').value = '';
    document.getElementById('summaryAmount').textContent = '0₫';
    document.getElementById('agreeTerms').checked = false;
    document.getElementById('agreeTerms').disabled = true;
    document.getElementById('paymentSubmitBtn').disabled = true;
    updateRemainingBalance();
}

// Thay thế hàm startOtpTimer

function startOtpTimer() {
    let timeLeft = 5 * 60; // 5 phút thay vì 10 phút
    const timerElement = document.getElementById('otpTimer');

    if (otpTimerInterval) {
        clearInterval(otpTimerInterval);
    }

    otpTimerInterval = setInterval(() => {
        const minutes = Math.floor(timeLeft / 60);
        const seconds = timeLeft % 60;

        timerElement.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;

        if (timeLeft <= 60) {
            timerElement.classList.add('urgent');
        }

        if (timeLeft <= 0) {
            clearInterval(otpTimerInterval);
            timerElement.textContent = 'Đã hết hạn';
            showNotification('Mã OTP đã hết hạn', 'error');

            // Disable verify button
            const verifyBtn = document.getElementById('verifyOtpBtn');
            if (verifyBtn) {
                verifyBtn.disabled = true;
            }

            // Auto close modal after 3 seconds
            setTimeout(() => {
                closeOtpModal();
            }, 3000);
        }

        timeLeft--;
    }, 1000);
}

function startResendTimer() {
    let timeLeft = 30;
    const resendBtn = document.getElementById('resendOtp');
    
    if (!resendBtn) {
        console.error('Resend button not found');
        return;
    }

    if (resendTimerInterval) {
        clearInterval(resendTimerInterval);
    }

    resendBtn.disabled = true;
    
    // Update button text directly since there's no separate resendText element
    const originalText = resendBtn.innerHTML;

    resendTimerInterval = setInterval(() => {
        resendBtn.innerHTML = `Gửi lại (${timeLeft}s)`;

        if (timeLeft <= 0) {
            clearInterval(resendTimerInterval);
            resendBtn.disabled = false;
            resendBtn.innerHTML = 'Gửi lại mã';
        }

        timeLeft--;
    }, 1000);
}

async function verifyOtp() {
    const otpValue = getOtpValue(); // Sử dụng getOtpValue() thay vì checkOtpComplete()
    
    if (!otpValue || otpValue.length !== 6) {
        showNotification('Vui lòng nhập đầy đủ mã OTP', 'warning');
        return;
    }
    
    if (!currentTransaction || !currentMssv) {
        showNotification('Không tìm thấy thông tin giao dịch', 'error');
        return;
    }

    const verifyBtn = document.getElementById('verifyOtpBtn');
    verifyBtn.disabled = true;
    verifyBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang xác thực...';

    try {
        const response = await fetch('api/index.php/verifyPaymentOTP', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: currentUserId,
                otp: otpValue,
                transactionCode: currentTransaction.code,
                mssv: currentMssv
            })
        });

        const result = await response.json();

        if (result.success) {
            // Update user balance
            currentUserData.balance = result.new_balance;
            updateUserInterface(currentUserData);

            // Close OTP modal
            closeOtpModal();

            // Show payment receipt
            showPaymentReceipt(result.transaction);

            // Reload transaction history
            loadTransactionHistory();

            // Reset payment form
            resetPaymentForm();
            
            showNotification('Thanh toán học phí thành công!', 'success');
        } else {
            showNotification(result.message, 'error');
            
            // Clear OTP on error
            clearOtp();
            
            // Focus on first input
            setTimeout(() => {
                const firstInput = document.querySelector('.otp-input');
                if (firstInput) {
                    firstInput.focus();
                }
            }, 100);
        }
    } catch (error) {
        console.error('Error verifying OTP:', error);
        showNotification('Lỗi kết nối đến máy chủ', 'error');
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.innerHTML = '<i class="fas fa-check"></i> Xác nhận';
    }
}

// Thay đổi hàm showPaymentReceipt để hiển thị modal biên lai
function showPaymentReceipt(transaction) {
    // Tạo modal biên lai
    const receiptModal = document.createElement('div');
    receiptModal.className = 'modal receipt-modal';
    receiptModal.id = 'receiptModal';

    const currentDate = new Date().toLocaleDateString('vi-VN');
    const currentTime = new Date().toLocaleTimeString('vi-VN');

    receiptModal.innerHTML = `
        <div class="modal-content receipt-content">
            <div class="modal-header">
                <h2><i class="fas fa-check-circle"></i> Thanh toán thành công</h2>
                <button class="modal-close" onclick="document.getElementById('receiptModal').remove()">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="modal-body receipt-body">
                <div class="receipt-logo">
                    <i class="fas fa-university"></i>
                    <span>TRƯỜNG ĐẠI HỌC ABC</span>
                </div>
                <h3 class="receipt-title">BIÊN LAI THANH TOÁN HỌC PHÍ</h3>
                <div class="receipt-date">Ngày: ${currentDate}</div>
                <div class="receipt-code">Mã giao dịch: ${transaction.transactionHistoryCode}</div>
                
                <div class="receipt-details">
                    <div class="receipt-row">
                        <span>Sinh viên:</span>
                        <span>${transaction.studentName}</span>
                    </div>
                    <div class="receipt-row">
                        <span>MSSV:</span>
                        <span>${transaction.mssv}</span>
                    </div>
                    <div class="receipt-row">
                        <span>Người nộp:</span>
                        <span>${currentUserData.userName}</span>
                    </div>
                    <div class="receipt-row">
                        <span>Nội dung:</span>
                        <span>${transaction.content}</span>
                    </div>
                    <div class="receipt-row">
                        <span>Số tiền:</span>
                        <span>${formatCurrency(transaction.transactionAmount)}</span>
                    </div>
                    <div class="receipt-row">
                        <span>Phương thức:</span>
                        <span>Ví điện tử</span>
                    </div>
                    <div class="receipt-row">
                        <span>Trạng thái:</span>
                        <span>Thành công</span>
                    </div>
                </div>
                
                <div class="receipt-note">
                    Cảm ơn bạn đã sử dụng dịch vụ thanh toán học phí trực tuyến!
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-outline" onclick="printReceipt()">
                    <i class="fas fa-print"></i> In biên lai
                </button>
                <button class="btn btn-primary" onclick="document.getElementById('receiptModal').remove()">
                    <i class="fas fa-check"></i> Hoàn tất
                </button>
            </div>
        </div>
    `;

    receiptModal.style.display = 'flex';
    document.body.appendChild(receiptModal);
}

// Hàm in biên lai
function printReceipt() {
    window.print();
}

// Utility functions
function showSection(sectionName) {
    // Hide all sections
    document.querySelectorAll('.section').forEach(section => {
        section.classList.remove('active');
    });

    // Show selected section
    const targetSection = document.getElementById(sectionName + '-section');
    if (targetSection) {
        targetSection.classList.add('active');
    }

    // Update navigation
    document.querySelectorAll('.sidebar-nav a').forEach(link => {
        link.parentElement.classList.remove('active');
    });

    const activeLink = document.querySelector(`.sidebar-nav a[href="#${sectionName}"]`);
    if (activeLink) {
        activeLink.parentElement.classList.add('active');
    }

    // Update page title
    const titles = {
        'dashboard': 'Trang chủ',
        'payment': 'Thanh toán học phí',
        'history': 'Lịch sử giao dịch',
        'profile': 'Hồ sơ cá nhân'
    };
    
    document.getElementById('pageTitle').textContent = titles[sectionName] || 'Dashboard';

    // Load data when switching to history section
    if (sectionName === 'history') {
        loadTransactionHistory();
    }
}

// Format currency function
function formatCurrency(amount) {
    if (!amount) return '0₫';
    return parseInt(amount).toLocaleString('vi-VN') + '₫';
}

// Format date function
function formatDate(dateString) {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('vi-VN') + ' ' + date.toLocaleTimeString('vi-VN');
}

// Notification system
function showNotification(message, type = 'info') {
    // Remove existing notifications
    document.querySelectorAll('.notification').forEach(n => n.remove());

    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    
    const icons = {
        'success': 'fas fa-check-circle',
        'error': 'fas fa-exclamation-circle',
        'warning': 'fas fa-exclamation-triangle',
        'info': 'fas fa-info-circle'
    };

    notification.innerHTML = `
        <div class="notification-icon">
            <i class="${icons[type] || icons.info}"></i>
        </div>
        <div class="notification-message">${message}</div>
        <button class="notification-close" onclick="this.parentElement.remove()">
            <i class="fas fa-times"></i>
        </button>
    `;

    // Create notification container if it doesn't exist
    let container = document.querySelector('.notification-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'notification-container';
        document.body.appendChild(container);
    }

    container.appendChild(notification);

    // Auto remove after 5 seconds
    setTimeout(() => {
        if (notification.parentElement) {
            notification.remove();
        }
    }, 5000);
}

// Top up balance function (placeholder)
function topUpBalance() {
    showNotification('Tính năng nạp tiền sẽ được cập nhật sớm', 'info');
}

// Logout function
function logout() {
    if (confirm('Bạn có chắc chắn muốn đăng xuất?')) {
        localStorage.removeItem('loggedInUser');
        localStorage.removeItem('userId');
        localStorage.removeItem('loginTime');
        window.location.href = 'index.html';
    }
}

// Hàm cập nhật thời gian remaining real-time
function startTransactionCountdown() {
    setInterval(() => {
        const timeRemainingElements = document.querySelectorAll('.time-remaining');
        
        timeRemainingElements.forEach(element => {
            const row = element.closest('tr');
            if (!row) return;
            
            // Tìm mssv từ nút hủy
            const cancelBtn = row.querySelector('[onclick*="cancelTransactionFromHistory"]');
            if (!cancelBtn) return;
            
            const mssvMatch = cancelBtn.getAttribute('onclick').match(/cancelTransactionFromHistory\((\d+)\)/);
            if (!mssvMatch) return;
            
            const mssv = mssvMatch[1];
            
            // Tìm thông tin lock expires từ dữ liệu đã load
            const transaction = currentTransactions.find(tx => tx.mssv == mssv && tx.display_status === 'pending');
            if (!transaction || !transaction.lock_expires) return;
            
            const now = new Date();
            const expires = new Date(transaction.lock_expires);
            const diff = expires - now;
            
            if (diff <= 0) {
                element.textContent = 'Đã hết hạn';
                element.classList.add('urgent');
                
                // Disable buttons
                const actions = row.querySelector('.transaction-actions');
                if (actions) {
                    const buttons = actions.querySelectorAll('button');
                    buttons.forEach(btn => btn.disabled = true);
                }
                
                // Reload transactions để cleanup
                setTimeout(() => {
                    loadTransactionHistory();
                }, 2000);
            } else {
                const minutes = Math.floor(diff / 60000);
                const seconds = Math.floor((diff % 60000) / 1000);
                element.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
                
                // Add urgent class if less than 1 minute
                if (diff < 60000) {
                    element.classList.add('urgent');
                }
            }
        });
    }, 1000); // Update every second
}

// Biến global để lưu transactions hiện tại
let currentTransactions = [];

// Debug functions
async function testPendingTransactions() {
    console.log('Testing pending transactions...');
    console.log('Current user ID:', currentUserId);
    
    try {
        const response = await fetch(`api/index.php/getPendingTransactions?userId=${currentUserId}`);
        const result = await response.json();
        console.log('API Response:', result);
        alert('Pending transactions: ' + JSON.stringify(result, null, 2));
    } catch (error) {
        console.error('Error:', error);
        alert('Error: ' + error.message);
    }
}

// Khi tải trang
window.addEventListener('load', function() {
    // Nếu có lỗi với các hàm, log ra để debug
    console.log('Dashboard loaded successfully');
    console.log('Current user:', currentUser);
    console.log('Current user ID:', currentUserId);
});

// Export functions for debugging (chỉ trong development)
if (typeof window !== 'undefined') {
    window.debugDashboard = {
        testPendingTransactions,
        testApiConnection,
        showOtpModal,
        currentTransaction,
        currentMssv,
        currentUserData
    };
}

