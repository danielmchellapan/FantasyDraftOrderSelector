const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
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
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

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

// HTML Page Routes
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "html", "index.html")));
app.get("/index.html", (req, res) => res.sendFile(path.join(__dirname, "public", "html", "index.html")));
app.get("/login.html", (req, res) => res.sendFile(path.join(__dirname, "public", "html", "login.html")));
app.get("/news.html", (req, res) => res.sendFile(path.join(__dirname, "public", "html", "news.html")));
app.get("/contact.html", (req, res) => res.sendFile(path.join(__dirname, "public", "html", "contact.html")));

// Auth Routes
app.post("/signup", async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password || username.trim().length < 3 || password.length < 6) {
            return res.status(400).json({ message: "Username must be 3+ chars and password 6+ chars." });
        }

        const cleanUsername = username.trim();
        const hashedPassword = await bcrypt.hash(password, 10);

        const result = await pool.query(
            "INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username",
            [cleanUsername, hashedPassword]
        );

        const newUser = result.rows[0];
        const token = jwt.sign({ id: newUser.id, username: newUser.username }, JWT_SECRET, { expiresIn: "7d" });

        res.status(201).json({ message: "Account created!", token, username: newUser.username });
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

        const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "7d" });
        res.status(200).json({ message: "Login successful!", token, username: user.username });
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).json({ message: "Server error during login." });
    }
});

// NBA Players API Route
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
            headers: { Authorization: process.env.BALLDONTLIE_API_KEY }
        });

        if (!response.ok) {
            const errorBody = await response.text();
            return res.status(response.status).json({ message: errorBody });
        }

        const data = await response.json();
        res.json(data);
    } catch (error) {
        console.error("Failed to fetch NBA players:", error);
        res.status(500).json({ message: "Failed to fetch NBA players." });
    }
});

// Multi-Room Store & Snake Draft Helpers
const rooms = {
    "nba-1": { id: "nba-1", name: "NBA Casual League", maxPlayers: 6, players: [], draftOrder: [], turnIndex: 0, started: false, draftedIds: new Set() },
    "nba-2": { id: "nba-2", name: "NBA Pro 8-Team", maxPlayers: 8, players: [], draftOrder: [], turnIndex: 0, started: false, draftedIds: new Set() },
    "nba-3": { id: "nba-3", name: "NBA Head-to-Head Duel", maxPlayers: 2, players: [], draftOrder: [], turnIndex: 0, started: false, draftedIds: new Set() }
};

function fisherYatesShuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// Snake Draft Turn Calculator (Round 1: 0->N-1, Round 2: N-1->0, etc.)
function getSnakeTurnInfo(room) {
    const n = room.draftOrder.length;
    if (!room.started || n === 0) return { currentDrafter: null, round: 1, pickInRound: 1 };

    const roundIndex = Math.floor(room.turnIndex / n);
    const posInRound = room.turnIndex % n;
    const isReverseRound = roundIndex % 2 === 1;
    const orderIndex = isReverseRound ? (n - 1 - posInRound) : posInRound;

    return {
        currentDrafter: room.draftOrder[orderIndex],
        round: roundIndex + 1,
        pickInRound: posInRound + 1
    };
}

function getRoomSummaries() {
    return Object.values(rooms).map(r => ({
        id: r.id,
        name: r.name,
        playerCount: r.players.length,
        maxPlayers: r.maxPlayers,
        started: r.started
    }));
}

// Draft Pick Route (Room-aware + Snake Turn Enforced)
app.post("/api/draft/pick", authenticateToken, async (req, res) => {
    try {
        const { playerApiId, playerName, roomId } = req.body;
        const userId = req.user.id;
        const username = req.user.username;
        const room = rooms[roomId];

        if (!room || !room.started) {
            return res.status(400).json({ message: "Join a room and start the draft before picking!" });
        }

        const { currentDrafter } = getSnakeTurnInfo(room);
        if (currentDrafter !== username) {
            return res.status(403).json({ message: `Wait your turn! It is currently ${currentDrafter}'s pick.` });
        }

        if (room.draftedIds.has(Number(playerApiId))) {
            return res.status(409).json({ message: `${playerName} has already been drafted in this room!` });
        }

        const result = await pool.query(
            `INSERT INTO rosters (user_id, player_api_id, player_name, sport)
             VALUES ($1, $2, $3, 'NBA') RETURNING *`,
            [userId, playerApiId, playerName]
        );

        room.draftedIds.add(Number(playerApiId));
        room.turnIndex += 1;

        const nextTurn = getSnakeTurnInfo(room);

        io.to(roomId).emit("playerDrafted", {
            playerApiId: Number(playerApiId),
            playerName,
            draftedBy: username,
            nextDrafter: nextTurn.currentDrafter,
            round: nextTurn.round,
            pickInRound: nextTurn.pickInRound
        });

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
        res.status(500).json({ message: "Failed to load roster." });
    }
});

// Socket.IO Room & Snake Draft Events
io.on("connection", (socket) => {
    // Send available rooms & live counts immediately upon connection
    socket.emit("roomsList", getRoomSummaries());

    socket.on("createRoom", ({ roomName, maxPlayers }) => {
        const cleanName = (roomName || "").trim();
        const cap = Number(maxPlayers);
        if (!cleanName || cap < 2 || cap > 20 || cap % 2 !== 0) {
            socket.emit("draftError", "Room name required and max players must be an even number (2-20).");
            return;
        }
        const id = "room-" + Date.now();
        rooms[id] = {
            id,
            name: cleanName,
            maxPlayers: cap,
            players: [],
            draftOrder: [],
            turnIndex: 0,
            started: false,
            draftedIds: new Set()
        };
        io.emit("roomsList", getRoomSummaries());
    });

    socket.on("joinRoom", ({ roomId, username }) => {
        const room = rooms[roomId];
        if (!room || !username) return;

        // Leave any previous room
        if (socket.currentRoomId && rooms[socket.currentRoomId]) {
            const prevRoom = rooms[socket.currentRoomId];
            if (!prevRoom.started) {
                prevRoom.players = prevRoom.players.filter(p => p.username !== username);
                io.to(prevRoom.id).emit("roomStateUpdate", {
                    roomName: prevRoom.name,
                    players: prevRoom.players.map(p => p.username),
                    started: prevRoom.started,
                    draftOrder: prevRoom.draftOrder,
                    draftedIds: Array.from(prevRoom.draftedIds),
                    ...getSnakeTurnInfo(prevRoom)
                });
            }
            socket.leave(socket.currentRoomId);
        }
        const alreadyIn = room.players.find(p => p.username === username);
        if (!alreadyIn) {
            if (room.started) {
                socket.emit("draftError", "This draft has already started!");
                return;
            }
            if (room.players.length >= room.maxPlayers) {
                socket.emit("draftError", "This room is full!");
                return;
            }
            room.players.push({ socketId: socket.id, username });
        } else {
            alreadyIn.socketId = socket.id;
        }
        socket.join(roomId);
        socket.currentRoomId = roomId;
        socket.username = username;
        // Broadcast updated player counts to room browser & room members
        io.emit("roomsList", getRoomSummaries());
        io.to(roomId).emit("roomStateUpdate", {
            roomName: room.name,
            players: room.players.map(p => p.username),
            started: room.started,
            draftOrder: room.draftOrder,
            draftedIds: Array.from(room.draftedIds),
            ...getSnakeTurnInfo(room)
        });
    });
    socket.on("startSnakeDraft", (roomId) => {
        const room = rooms[roomId];
        if (!room || room.started) return;
        if (room.players.length < 2) {
            socket.emit("draftError", "Need at least 2 managers in the room to start!");
            return;
        }
        room.started = true;
        room.turnIndex = 0;
        room.draftOrder = fisherYatesShuffle(room.players.map(p => p.username));
        const turnInfo = getSnakeTurnInfo(room);
        io.emit("roomsList", getRoomSummaries());
        io.to(roomId).emit("draftStarted", {
            draftOrder: room.draftOrder,
            ...turnInfo
        });
    });
    socket.on("resetRoom", async (roomId) => {
        const room = rooms[roomId];
        if (!room) return;
        await pool.query("DELETE FROM rosters WHERE sport = 'NBA'");
        room.started = false;
        room.turnIndex = 0;
        room.draftOrder = [];
        room.draftedIds.clear();
        io.emit("roomsList", getRoomSummaries());
        io.to(roomId).emit("draftReset");
    });
    socket.on("disconnect", () => {
        const room = rooms[socket.currentRoomId];
        if (room && !room.started) {
            room.players = room.players.filter(p => p.socketId !== socket.id);
            io.emit("roomsList", getRoomSummaries());
            io.to(room.id).emit("roomStateUpdate", {
                roomName: room.name,
                players: room.players.map(p => p.username),
                started: room.started,
                draftOrder: room.draftOrder,
                draftedIds: Array.from(room.draftedIds),
                ...getSnakeTurnInfo(room)
            });
        }
    });
});
server.listen(PORT, () => {
    console.log("Server + Socket.IO running on http://localhost:" + PORT);
});