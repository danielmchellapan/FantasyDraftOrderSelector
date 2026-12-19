const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || "dev_secret_change_in_env";

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Parse incoming JSON (required for fetch("/login") call)
app.use(express.json());

// 2. Serve existing html, css, and js folders statically
app.use(express.static(path.join(__dirname, 'public')));

// 3. Redirect root "/" to the main draft page
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "html", "index.html"));
});

app.get("/index.html", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "html", "index.html"));
});

app.get("/login.html", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "html", "login.html"));
});

app.get("/news.html", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "html", "news.html"));
});

app.get("/contact.html", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "html", "contact.html"));
});

// 4. Temporary in-memory user store (will replace this with a real database)
const users = [];

// 5. Sign-up route
app.post("/signup", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password || username.trim().length < 3 || password.length < 6) 
        {
            return res.status(400).json({
                message: "Username must be 3+ chars and password 6+ chars."
            });
        }

        const cleanUsername = username.trim();
        const existingUser = users.find(
            u => u.username.toLowerCase() === cleanUsername.toLowerCase()
        );

        if (existingUser) 
        {
            return res.status(409).json({ message: "Username is already taken." });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = {
            id: users.length + 1,
            username: cleanUsername,
            password: hashedPassword
        };
        users.push(newUser);

        const token = jwt.sign({ id: newUser.id, username: newUser.username }, JWT_SECRET, 
        {
            expiresIn: "7d"
        });

        res.status(201).json({
            message: "Account created!",
            token,
            username: newUser.username
        });
    } catch (error) 
    {
        console.error("Signup error:", error);
        res.status(500).json({ message: "Server error during sign up." });
    }
});

// POST /login - Verify password and return JWT token
app.post("/login", async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = users.find(
            u => u.username.toLowerCase() === (username || "").trim().toLowerCase()
        );

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: "Invalid username or password." });
        }

        const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
            expiresIn: "7d"
        });

        res.status(200).json({
            message: "Login successful!",
            token,
            username: user.username
        });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ message: "Server error during login." });
    }
});
// 7. NBA players API route
// 7. NBA players API route
app.get("/api/nba/players", async (req, res) => {
    try {
        const search = req.query.search || "";
        const response = await fetch(
            `https://balldontlie.io{encodeURIComponent(search)}&per_page=25`,
            {
                headers: { Authorization: process.env.BALLDONTLIE_API_KEY }
            }
        );

        if (!response.ok) {
            throw new Error(`Error fetching players: ${response.status} ${response.statusText}`);
        }

        const data = await response.json();
        res.json(data);
    } catch (error) {
        console.error("Failed to fetch NBA players:", error);
        res.status(500).json({ message: "Failed to fetch NBA players." });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
