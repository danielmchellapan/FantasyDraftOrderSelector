const socket = io();
const token = localStorage.getItem("token");
const loggedInUser = localStorage.getItem("username");
const authNav = document.getElementById("authNav");

// Redirect unauthenticated visitors to Login / Sign Up
if (!token || !loggedInUser) {
    window.location.href = "/login.html";
}

// Show logged-in username & Logout button
if (authNav && loggedInUser) {
    authNav.innerHTML = `<span>Hi, ${loggedInUser}</span> | <a href="#" id="logoutBtn">Logout</a>`;
    document.getElementById("logoutBtn").addEventListener("click", (e) => {
        e.preventDefault();
        localStorage.removeItem("token");
        localStorage.removeItem("username");
        window.location.href = "/login.html";
    });
}

let activeRoomId = null;
let draftedPlayerIds = new Set();
let currentSearchQuery = "james";

const roomBrowserSection = document.getElementById("roomBrowserSection");
const draftRoomWrapper = document.getElementById("draftRoomWrapper");
const turnBanner = document.getElementById("turnBanner");

// 1. Render Available Rooms & Live Player Counts
socket.on("roomsList", (rooms) => {
    const grid = document.getElementById("roomsGrid");
    if (!grid) return;

    grid.innerHTML = rooms.map(room => {
        const isFull = room.playerCount >= room.maxPlayers;
        const statusText = room.started ? "Draft In Progress" : (isFull ? "Full" : "Open Lobby");
        return `
            <div class="room-card">
                <div>
                    <h4>${room.name}</h4>
                    <p class="subtitle">Players: <strong>${room.playerCount} / ${room.maxPlayers}</strong></p>
                    <span class="room-badge ${room.started ? "in-progress" : ""}">${statusText}</span>
                </div>
                <button class="btn-primary" ${room.started || isFull ? "disabled" : ""}
                    onclick="joinDraftRoom('${room.id}')">
                    Join Room
                </button>
            </div>
        `;
    }).join("");
});

function joinDraftRoom(roomId) {
    activeRoomId = roomId;
    socket.emit("joinRoom", { roomId, username: loggedInUser });
    roomBrowserSection.classList.add("hidden");
    draftRoomWrapper.classList.remove("hidden");
    loadNbaPlayers("james");
    loadMyRoster();
}

document.getElementById("leaveRoomBtn")?.addEventListener("click", () => {
    activeRoomId = null;
    draftRoomWrapper.classList.add("hidden");
    roomBrowserSection.classList.remove("hidden");
});

document.getElementById("createRoomBtn")?.addEventListener("click", () => {
    const roomName = document.getElementById("newRoomName").value.trim();
    const maxPlayers = document.getElementById("newRoomMax").value;
    socket.emit("createRoom", { roomName, maxPlayers });
    document.getElementById("newRoomName").value = "";
});

// 2. Active Room State & Snake Draft Events
socket.on("roomStateUpdate", ({ roomName, players, started, draftOrder, draftedIds, currentDrafter, round, pickInRound }) => {
    document.getElementById("activeRoomTitle").textContent = roomName;
    document.getElementById("lobbyList").innerHTML = players.map(name => `<li>🟢 ${name}</li>`).join("");

    draftedPlayerIds = new Set(draftedIds || []);
    if (started) {
        renderDraftOrder(draftOrder);
        updateTurnBanner(currentDrafter, round, pickInRound);
    }
    loadNbaPlayers(currentSearchQuery);
});

socket.on("draftStarted", ({ draftOrder, currentDrafter, round, pickInRound }) => {
    renderDraftOrder(draftOrder);
    updateTurnBanner(currentDrafter, round, pickInRound);
});

socket.on("playerDrafted", ({ playerApiId, playerName, draftedBy, nextDrafter, round, pickInRound }) => {
    draftedPlayerIds.add(Number(playerApiId));
    loadNbaPlayers(currentSearchQuery);

    const feedList = document.getElementById("draftFeedList");
    const li = document.createElement("li");
    li.textContent = `${draftedBy} drafted ${playerName}`;
    feedList.prepend(li);

    if (nextDrafter) {
        updateTurnBanner(nextDrafter, round, pickInRound);
    }
    if (draftedBy === loggedInUser) {
        loadMyRoster();
    }
});

socket.on("draftReset", () => {
    draftedPlayerIds.clear();
    document.getElementById("draftOrderRandomized").innerHTML = "";
    document.getElementById("draftFeedList").innerHTML = "";
    turnBanner.className = "turn-banner";
    turnBanner.textContent = "Room reset! Click 'Shuffle & Start Snake Draft' when ready.";
    loadNbaPlayers(currentSearchQuery);
    loadMyRoster();
});

socket.on("draftError", (msg) => alert(msg));

function renderDraftOrder(draftOrder) {
    const el = document.getElementById("draftOrderRandomized");
    el.innerHTML = draftOrder.map((name, i) => `<li>Slot #${i + 1}: ${name}</li>`).join("");
}

function updateTurnBanner(currentDrafter, round = 1, pickInRound = 1) {
    if (!currentDrafter) return;
    const roundLabel = `Round ${round}, Pick ${pickInRound}`;
    if (currentDrafter === loggedInUser) {
        turnBanner.className = "turn-banner your-turn";
        turnBanner.textContent = `🐍 ${roundLabel} — YOUR TURN TO PICK (${loggedInUser})!`;
    } else {
        turnBanner.className = "turn-banner";
        turnBanner.textContent = `⏳ ${roundLabel} — Waiting on ${currentDrafter}...`;
    }
}

document.getElementById("startDraftBtn")?.addEventListener("click", () => {
    if (activeRoomId) socket.emit("startSnakeDraft", activeRoomId);
});

document.getElementById("resetDraftBtn")?.addEventListener("click", () => {
    if (activeRoomId && confirm("Reset this draft room and clear rosters?")) {
        socket.emit("resetRoom", activeRoomId);
    }
});

// 3. Search & Draft NBA Players
async function loadNbaPlayers(searchQuery = "") {
    currentSearchQuery = searchQuery;
    const tbody = document.getElementById("playerPoolBody");
    if (!tbody) return;
    tbody.innerHTML = "<tr><td colspan='4'>Loading players...</td></tr>";

    try {
        const res = await fetch(`/api/nba/players?search=${encodeURIComponent(searchQuery)}`);
        const json = await res.json();

        tbody.innerHTML = "";
        (json.data || []).forEach(player => {
            const fullName = `${player.first_name} ${player.last_name}`;
            const isDrafted = draftedPlayerIds.has(Number(player.id));

            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td>${fullName}</td>
                <td>${player.position || "N/A"}</td>
                <td>${player.team?.abbreviation || "FA"}</td>
                <td>
                    <button class="btn-primary" ${isDrafted ? "disabled" : ""}
                        onclick="draftPlayer(${player.id}, '${fullName.replace(/'/g, "\\'")}')">
                        ${isDrafted ? "Drafted" : "Draft"}
                    </button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    } catch (err) {
        tbody.innerHTML = "<tr><td colspan='4'>Error loading NBA players.</td></tr>";
    }
}

async function draftPlayer(playerApiId, playerName) {
    const res = await fetch("/api/draft/pick", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ playerApiId, playerName, roomId: activeRoomId })
    });

    const data = await res.json();
    if (!res.ok) {
        alert(data.message || "Could not draft player.");
    }
}

async function loadMyRoster() {
    const res = await fetch("/api/draft/my-roster", {
        headers: { "Authorization": `Bearer ${token}` }
    });
    if (!res.ok) return;

    const picks = await res.json();
    const rosterList = document.getElementById("myRosterList");
    rosterList.innerHTML = picks.map((p, i) => `<li>#${i + 1} — ${p.player_name}</li>`).join("");
}

document.getElementById("searchPlayerBtn")?.addEventListener("click", () => {
    const query = document.getElementById("playerSearchInput").value.trim();
    loadNbaPlayers(query);
});
