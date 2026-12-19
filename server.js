const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Parse incoming JSON (required for fetch("/login") call)
app.use(express.json());

// 2. Serve existing html, css, and js folders statically
app.use(express.static(path.join(__dirname, 'public')));

// 3. Redirect root "/" to the main draft page
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'html', 'index.html'));
});

// 4. Temporary in-memory user store (will replace this with a real database)
const users = [];

// 5. Sign-up route
app.post("/signup", (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) 
    {
        return res.status(400).json({ message: "Username and password are required." });
    }
    users.push({ username, password });
    res.status(201).json({ message: "Account created.", username });
});

// 6. Login route (matches existing login.js fetch("/login") endpoint)
app.post("/login", (req, res) => {
    const { username, password } = req.body;
    const user = users.find(u => u.username === username && u.password === password);
    if (!user) {
        return res.status(401).json({ message: "Invalid username or password." });
    }
    res.json({ message: "Login successful.", username: user.username });
});
// 7. NBA players API route
app.get("/api/nba/players", async (req, res) => {
    try {
        const search = req.query.search || '';
        const response = await fetch(
            `https://balldontlie.io{encodeURIComponent(search)}&per_page=25`,
            {
                headers: { Authorization: process.env.BALLDONTLIE_API_KEY }
            }

        );

        if (!response.ok) {
            throw new Error(`Error fetching players: ${response.statusText}`);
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
