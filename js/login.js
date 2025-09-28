document.addEventListener('DOMContentLoaded', function () {
    const loginForm = document.getElementById('loginForm');

    // Check if user already logged in - Sửa logic này
    const loggedInUser = localStorage.getItem('loggedInUser');
    const userId = localStorage.getItem('userId');

    // Chỉ redirect nếu CẢ HAI giá trị đều hợp lệ
    if (loggedInUser && userId && loggedInUser.trim() !== '' && userId.trim() !== '') {
        console.log('User already logged in, redirecting...');
        window.location.href = 'dashboard.html';
        return;
    }

    // Clear any invalid data
    if (!loggedInUser || !userId) {
        localStorage.removeItem('loggedInUser');
        localStorage.removeItem('userId');
        localStorage.removeItem('loginTime');
    }

    loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();

        const submitBtn = loginForm.querySelector('.login-btn');
        const username = document.getElementById('username').value.trim();
        const password = document.getElementById('password').value.trim();

        if (!username || !password) {
            showError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
            return;
        }

        // Show loading
        submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang đăng nhập...';
        submitBtn.disabled = true;

        try {
            console.log('Sending login request...', { username, password });

            // Thử các URL khác nhau để đảm bảo kết nối
            const apiUrls = [
                'api/index.php/validateUser',
                './api/index.php/validateUser',
                '/TuitionFee/api/index.php/validateUser'
            ];

            let response = null;
            let lastError = null;

            for (const url of apiUrls) {
                try {
                    console.log(`Trying URL: ${url}`);

                    response = await fetch(url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            username: username,
                            password: password
                        })
                    });

                    if (response.ok) {
                        console.log(`Success with URL: ${url}`);
                        break;
                    } else {
                        console.log(`Failed with URL: ${url}, Status: ${response.status}`);
                    }
                } catch (error) {
                    console.log(`Error with URL: ${url}`, error);
                    lastError = error;
                    continue;
                }
            }

            if (!response || !response.ok) {
                throw lastError || new Error('All API endpoints failed');
            }

            console.log('Response status:', response.status);
            const result = await response.json();
            console.log('Response data:', result);

            if (result.success) {
                // Store user info
                localStorage.setItem('loggedInUser', result.user.userName);
                localStorage.setItem('userId', result.user.userId.toString());
                localStorage.setItem('loginTime', new Date().toISOString());
                localStorage.setItem('lastLoggedUser', result.user.userName);

                console.log('Login successful, redirecting to dashboard...');
                // Redirect to dashboard
                window.location.href = 'dashboard.html';
            } else {
                showError(result.message || 'Tên đăng nhập hoặc mật khẩu không đúng!');
            }
        } catch (error) {
            console.error('Full error details:', error);
            showError('Lỗi kết nối đến máy chủ. Vui lòng kiểm tra:\n1. XAMPP có đang chạy không?\n2. Apache có hoạt động không?\n3. Database có kết nối được không?');
        } finally {
            // Reset button
            submitBtn.innerHTML = '<span>Đăng nhập</span><i class="fas fa-sign-in-alt"></i>';
            submitBtn.disabled = false;
        }
    });

    // Auto-fill last logged in user (chỉ khi không có session hiện tại)
    if (!loggedInUser) {
        const lastUser = localStorage.getItem('lastLoggedUser');
        if (lastUser && document.getElementById('username')) {
            document.getElementById('username').value = lastUser;
        }
    }
});

function togglePassword() {
    const passwordInput = document.getElementById('password');
    const eyeIcon = document.getElementById('eyeIcon');

    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        eyeIcon.classList.remove('fa-eye');
        eyeIcon.classList.add('fa-eye-slash');
    } else {
        passwordInput.type = 'password';
        eyeIcon.classList.remove('fa-eye-slash');
        eyeIcon.classList.add('fa-eye');
    }
}

function fillDemo(username, password) {
    document.getElementById('username').value = username;
    document.getElementById('password').value = password;

    // Add animation effect
    const loginCard = document.querySelector('.login-card');
    loginCard.style.transform = 'scale(1.02)';
    setTimeout(() => {
        loginCard.style.transform = 'scale(1)';
    }, 200);
}

function showError(message) {
    const errorDiv = document.getElementById('errorMessage');
    if (errorDiv) {
        errorDiv.textContent = message;
        errorDiv.style.display = 'block';
        errorDiv.style.animation = 'fadeIn 0.3s ease';

        setTimeout(() => {
            errorDiv.style.animation = 'fadeOut 0.3s ease';
            setTimeout(() => {
                errorDiv.style.display = 'none';
            }, 300);
        }, 8000); // Tăng thời gian hiển thị lỗi
    }
}

