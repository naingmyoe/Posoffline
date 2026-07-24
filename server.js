const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path'); // 🌟 အသစ်ထည့်ထားသော Module (HTML ဖိုင်ကို ချိတ်ဆက်ရန်)

const app = express();
const PORT = process.env.PORT || 2000; // Port 2000 ကို အသုံးပြုထားပါသည်

// CORS Configuration
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

// 🌟 Admin Panel ကို Backend ကနေ တိုက်ရိုက်ပြပေးမည့် Route
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// SQLite Database ချိတ်ဆက်ခြင်း/ဖန်တီးခြင်း
const db = new sqlite3.Database('./pos_database.db', (err) => {
    if (err) {
        console.error('Database connection error:', err.message);
    } else {
        console.log('Connected to SQLite database.');
    }
});

// Users Table မရှိသေးပါက တည်ဆောက်ခြင်း
db.serialize(() => {
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phoneNo TEXT UNIQUE NOT NULL,
            username TEXT,
            businessName TEXT,
            businessType TEXT,
            address TEXT,
            role TEXT DEFAULT 'ADMIN',
            password TEXT NOT NULL,
            deviceId TEXT,
            status TEXT DEFAULT 'off',
            createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);
});

// 1. REGISTER API (/api/register)
app.post('/api/register', (req, res) => {
    const { phoneNo, username, businessName, businessType, address, role, password, deviceId } = req.body;

    if (!phoneNo || !password) {
        return res.status(400).json({ success: false, message: 'Phone number and password are required' });
    }

    const query = `
        INSERT INTO users (phoneNo, username, businessName, businessType, address, role, password, deviceId, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'off')
    `;

    db.run(query, [phoneNo, username, businessName, businessType, address, role || 'ADMIN', password, deviceId], function (err) {
        if (err) {
            if (err.message.includes('UNIQUE constraint failed')) {
                return res.status(400).json({ success: false, message: 'This phone number is already registered' });
            }
            return res.status(500).json({ success: false, message: 'Database error: ' + err.message });
        }
        res.json({ success: true, message: 'User registered successfully', id: this.lastID });
    });
});

// 2. LOGIN API (/api/login)
app.post('/api/login', (req, res) => {
    const { phoneNo, password, deviceId } = req.body;

    if (!phoneNo || !password) {
        return res.status(400).json({ success: false, status: 'off', message: 'Phone and password required' });
    }

    const query = `SELECT * FROM users WHERE phoneNo = ? AND password = ?`;

    db.get(query, [phoneNo, password], (err, user) => {
        if (err) {
            return res.status(500).json({ success: false, status: 'off', message: 'Database error' });
        }

        if (!user) {
            return res.status(401).json({ success: false, status: 'off', message: 'ဖုန်းနံပါတ် သို့မဟုတ် စကားဝှက် မှားယွင်းနေပါသည်' });
        }

        // deviceId Update လုပ်ခြင်း
        if (deviceId) {
            db.run(`UPDATE users SET deviceId = ? WHERE id = ?`, [deviceId, user.id]);
        }

        res.json({
            success: true,
            status: user.status, // 'on' သို့မဟုတ် 'off'
            message: user.status === 'on' ? 'Login successful' : 'Account pending admin activation',
            user: {
                phoneNo: user.phoneNo,
                username: user.username,
                businessName: user.businessName,
                businessType: user.businessType,
                address: user.address,
                role: user.role
            }
        });
    });
});

// 3. CHECK ACTIVATION STATUS API (/api/check-status)
app.post('/api/check-status', (req, res) => {
    const { phoneNo, deviceId } = req.body;

    let query = `SELECT status FROM users WHERE phoneNo = ?`;
    let params = [phoneNo];

    if (!phoneNo && deviceId) {
        query = `SELECT status FROM users WHERE deviceId = ?`;
        params = [deviceId];
    }

    db.get(query, params, (err, row) => {
        if (err || !row) {
            return res.json({ status: 'off' });
        }
        res.json({ status: row.status });
    });
});

// 4. ADMIN: ACCOUNT ACTIVATION / APPROVAL (/api/activate)
app.post('/api/activate', (req, res) => {
    const { phoneNo, status } = req.body; // status: 'on' or 'off'

    db.run(`UPDATE users SET status = ? WHERE phoneNo = ?`, [status || 'on', phoneNo], function(err) {
        if (err) {
            return res.status(500).json({ success: false, message: err.message });
        }
        res.json({ success: true, message: `Account ${phoneNo} status set to ${status || 'on'}` });
    });
});

// 5. GET ALL USERS (Admin Dashboard)
app.get('/api/users', (req, res) => {
    // deviceId ကိုပါ Select ထဲမှာ ထည့်ရေးပေးလိုက်ပါ
    db.all(`SELECT id, phoneNo, username, businessName, role, deviceId, status, createdAt FROM users`, [], (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json({ success: true, users: rows });
    });
});

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
