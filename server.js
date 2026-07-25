const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path'); 

const app = express();
const PORT = process.env.PORT || 2000; 

// 1. CORS Configuration fix
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

// 2. Admin Panel Route
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// 3. SQLite Database Connection
const db = new sqlite3.Database('./pos_database.db', (err) => {
    if (err) {
        console.error('Database connection error:', err.message);
    } else {
        console.log('Connected to SQLite database.');
    }
});

// 4. Create Users Table (If not exists)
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

// --- API ROUTES ---

// 5. REGISTER API (/api/register)
app.post('/api/register', (req, res) => {
    const { phoneNo, username, businessName, businessType, address, role, password, deviceId } = req.body;

    if (!phoneNo || !password) {
        return res.status(400).json({ success: false, message: 'Phone number and password are required' });
    }

    const query = `
        INSERT INTO users (phoneNo, username, businessName, businessType, address, role, password, deviceId, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'off')
    `;

    db.run(query, [phoneNo, username, businessName, businessType, address, role || 'ADMIN', password, deviceId || null], function (err) {
        if (err) {
            if (err.message.includes('UNIQUE constraint failed')) {
                return res.status(400).json({ success: false, message: 'This phone number is already registered' });
            }
            return res.status(500).json({ success: false, message: 'Database error: ' + err.message });
        }
        res.json({ success: true, message: 'User registered successfully', id: this.lastID });
    });
});

// 6. LOGIN API (/api/login) - Device Binding strictly enforced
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

        // ----------------------------------------------------
        // DEVICE BINDING LOGIC CHECK (NO OVERWRITE/UPDATE)
        // ----------------------------------------------------

        // CASE 1: Register စဉ်က deviceId မပါခဲ့ပါက ပထမဆုံးဝင်သည့် ဖုန်း၏ deviceId ကို Auto-Bind လုပ်မည်
        if (!user.deviceId && deviceId) {
            db.run(`UPDATE users SET deviceId = ? WHERE id = ?`, [deviceId, user.id]);
            user.deviceId = deviceId; // Local memory update for current response
        } 
        // CASE 2: Database ထဲတွင် deviceId ရှိပြီးဖြစ်သော်လည်း လက်ရှိဖုန်း၏ deviceId နှင့် မတူပါက Access ငြင်းပယ်မည်
        else if (user.deviceId && user.deviceId !== deviceId) {
            return res.status(403).json({ 
                success: false, 
                status: 'off', 
                message: 'ဤအကောင့်သည် အခြားဖုန်းတွင် Bind လုပ်ထားပြီးဖြစ်သည်။ မူရင်းဖုန်းဖြင့်သာ ဝင်ရောက်ပါ။' 
            });
        }

        // CASE 3: Device ID တူညီမှသာ Login အောင်မြင်ကြောင်း တုံ့ပြန်မည်
        res.json({
            success: true,
            status: user.status, 
            message: user.status === 'on' ? 'Login successful' : 'Account pending admin activation',
            user: {
                phoneNo: user.phoneNo,
                username: user.username,
                businessName: user.businessName,
                businessType: user.businessType,
                address: user.address,
                role: user.role,
                deviceId: user.deviceId
            }
        });
    });
});

// 7. CHECK ACTIVATION STATUS API (/api/check-status)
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

// 8. CHANGE PASSWORD API (/api/change-password)
app.post('/api/change-password', (req, res) => {
    const { phoneNo, oldPassword, newPassword } = req.body;

    if (!phoneNo || !oldPassword || !newPassword) {
        return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    db.get(`SELECT * FROM users WHERE phoneNo = ? AND password = ?`, [phoneNo, oldPassword], (err, user) => {
        if (err) return res.status(500).json({ success: false, message: 'Database error' });
        if (!user) return res.status(400).json({ success: false, message: 'ယခင်စကားဝှက် မှားယွင်းနေပါသည်' });

        db.run(`UPDATE users SET password = ? WHERE id = ?`, [newPassword, user.id], function(err) {
            if (err) return res.status(500).json({ success: false, message: 'Failed to update password' });
            res.json({ success: true, message: 'စကားဝှက် အောင်မြင်စွာ ပြောင်းလဲပြီးပါပြီ' });
        });
    });
});

// 9. DELETE USER API (/api/delete-user)
app.post('/api/delete-user', (req, res) => {
    const { phoneNo, password } = req.body;

    if (!phoneNo || !password) {
        return res.status(400).json({ success: false, message: 'Phone and password are required' });
    }

    db.get(`SELECT * FROM users WHERE phoneNo = ? AND password = ?`, [phoneNo, password], (err, user) => {
        if (err) return res.status(500).json({ success: false, message: 'Database error' });
        if (!user) return res.status(400).json({ success: false, message: 'စကားဝှက် မှားယွင်းနေပါသည်' });

        db.run(`DELETE FROM users WHERE id = ?`, [user.id], function(err) {
            if (err) return res.status(500).json({ success: false, message: 'Failed to delete user' });
            res.json({ success: true, message: 'အကောင့် အောင်မြင်စွာ ပယ်ဖျက်ပြီးပါပြီ' });
        });
    });
});

// 10. ADMIN: ACCOUNT ACTIVATION / APPROVAL (/api/activate)
app.post('/api/activate', (req, res) => {
    const { phoneNo, status } = req.body; 

    db.run(`UPDATE users SET status = ? WHERE phoneNo = ?`, [status || 'on', phoneNo], function(err) {
        if (err) {
            return res.status(500).json({ success: false, message: err.message });
        }
        res.json({ success: true, message: `Account ${phoneNo} status set to ${status || 'on'}` });
    });
});

// 11. GET ALL USERS (Admin Dashboard)
app.get('/api/users', (req, res) => {
    db.all(`SELECT id, phoneNo, username, businessName, role, deviceId, password, status, createdAt FROM users`, [], (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json({ success: true, users: rows });
    });
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
