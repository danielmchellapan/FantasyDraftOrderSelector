const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const pool = require("./db");

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error("FATAL ERROR: JWT_SECRET is not defined in .env");
    process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

// 1. Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function authenticateToken(req, res, next) {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token) return res.status(401).json({ message: "Please log in first." });

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ message: "Session expired. Log in again." });
        req.user = user;
        next();
    });
}

// 2. HTML Page Routes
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

// 3. Auth Routes (PostgreSQL)
app.post("/signup", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password || username.trim().length < 3 || password.length < 6) {
            return res.status(400).json({
                message: "Username must be 3+ chars and password 6+ chars."
            });
        }

        const cleanUsername = username.trim();
        const hashedPassword = await bcrypt.hash(password, 10);

        const result = await pool.query(
            "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
            [cleanUsername, hashedPassword]
        );

        const newUser = result.rows[0];
        const token = jwt.sign({ id: newUser.id, username: newUser.username }, JWT_SECRET, {
            expiresIn: "7d"
        });

        res.status(201).json({
            message: "Account created!",
            token,
            username: newUser.username
        });
    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({ message: "Username is already taken." });
        }
        console.error("Signup error:", error);
        res.status(500).json({ message: "Server error during sign up." });
    }
});

app.post("/login", async (req, res) => {
    try {
        const { username, password } = req.body;
        const result = await pool.query(
            "SELECT id, username, password_hash FROM users WHERE LOWER(username) = LOWER($1)",
            [(username || "").trim()]
        );

        const user = result.rows[0];
        if (!user || !(await bcrypt.compare(password, user.password_hash))) {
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

// 4. NBA Players API Route 
app.get("/api/nba/players", async (req, res) => {
    try {
        const rawSearch = (req.query.search || "").trim();
        const parts = rawSearch.split(/\s+/);

        const apiUrl = new URL("/v1/players", "https://" + "api.balldontlie.io");

        apiUrl.searchParams.set("per_page", "25");

        if (parts.length >= 2) {
            apiUrl.searchParams.set("first_name", parts[0]);
            apiUrl.searchParams.set("last_name", parts.slice(1).join(" "));
        } else if (rawSearch) {
            apiUrl.searchParams.set("search", rawSearch);
        }

        const response = await fetch(apiUrl.toString(), {
            headers: {
                Authorization: process.env.BALLDONTLIE_API_KEY
            }
        });

        if (!response.ok) {
            const errorBody = await response.text();
            console.error("BALLDONTLIE API error:", response.status, errorBody);
            return res.status(response.status).json({ message: errorBody });
        }

        const data = await response.json();
        res.json(data);
    } catch (error) {
        console.error("Failed to fetch NBA players:", error);
        res.status(500).json({ message: "Failed to fetch NBA players." });
    }
});

// 5. Draft & Roster Routes (PostgreSQL)
app.post("/api/draft/pick", authenticateToken, async (req, res) => {
    try {
        const { playerApiId, playerName } = req.body;
        const userId = req.user.id;

        const result = await pool.query(
            `INSERT INTO rosters (user_id, player_api_id, player_name, sport)
             VALUES ($1, $2, $3, 'NBA') RETURNING *`,
            [userId, playerApiId, playerName]
        );

        res.status(201).json({ message: `Drafted ${playerName}!`, pick: result.rows[0] });
    } catch (error) {
        console.error("Draft pick error:", error);
        res.status(500).json({ message: "Failed to save draft pick." });
    }
});

app.get("/api/draft/my-roster", authenticateToken, async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM rosters WHERE user_id = $1 ORDER BY drafted_at ASC",
            [req.user.id]
        );
        res.json(result.rows);
    } catch (error) {
        console.error("Fetch roster error:", error);
        res.status(500).json({ message: "Failed to load roster." });
    }
});

// 6. Start Server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
