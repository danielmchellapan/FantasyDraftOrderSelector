let isLoginMode = true;

const authForm = document.getElementById("authForm");
const formTitle = document.getElementById("formTitle");
const submitBtn = document.getElementById("submitBtn");
const toggleModeBtn = document.getElementById("toggleModeBtn");
const togglePrompt = document.getElementById("togglePrompt");
const authMessage = document.getElementById("authMessage");

// Toggle between Login and Sign Up modes
toggleModeBtn.addEventListener("click", () => {
    isLoginMode = !isLoginMode;
    authMessage.textContent = "";
    authMessage.className = "auth-message";

    if (isLoginMode) {
        formTitle.textContent = "Login";
        submitBtn.textContent = "Login";
        togglePrompt.textContent = "Don't have an account?";
        toggleModeBtn.textContent = "Sign Up";
    } else {
        formTitle.textContent = "Create Account";
        submitBtn.textContent = "Sign Up";
        togglePrompt.textContent = "Already have an account?";
        toggleModeBtn.textContent = "Login";
    }
});

// Handle form submission
authForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const username = event.target.username.value.trim();
    const password = event.target.password.value;
    const endpoint = isLoginMode ? "/login" : "/signup";

    try {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password })
        });

        const data = await response.json();

        if (!response.ok) {
            authMessage.textContent = data.message || "Authentication failed.";
            authMessage.className = "auth-message error";
            return;
        }

        // Save token & username so the draft room knows who is logged in
        localStorage.setItem("token", data.token);
        localStorage.setItem("username", data.username);

        authMessage.textContent = `${data.message} Redirecting...`;
        authMessage.className = "auth-message success";

        setTimeout(() => {
            window.location.href = "index.html";
        }, 800);
    } catch (error) {
        console.error("Auth request error:", error);
        authMessage.textContent = "Unable to connect to server.";
        authMessage.className = "auth-message error";
    }
});