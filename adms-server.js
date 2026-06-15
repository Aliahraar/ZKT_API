const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 81;


// cache to avoid duplicate spikes
const cache = new Set();

// ======================
// BODY PARSING (IMPORTANT)
// ======================
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.text({ type: '*/*' }));



// ======================
// LARAVEL API SENDER
// ======================
async function sendToLaravel(data) {
    try {
        const laravelUrl = 'http://127.0.0.1:8000/api/attendance';
        
        // Format data according to Laravel controller expectations
        const deviceData = {
            device_data: {
                body: {
                    data: data.raw
                }
            }
        };
        
        const response = await axios.post(laravelUrl, deviceData, {
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            }
        });
        
        console.log('✅ Data sent to Laravel successfully');
        console.log('📝 Laravel Response:', response.data);
        
    } catch (error) {
        console.error('❌ Error sending to Laravel:', error.message);
        if (error.response) {
            console.error('📝 Laravel Error Response:', error.response.data);
        }
    }
}

// ======================
// FILE SAVER
// ======================
function saveDataToFile(data) {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const filename = `attendance_${today}.log`;
    const filepath = path.join(__dirname, filename);
    
    const logEntry = {
        timestamp: new Date().toISOString(),
        data: data
    };
    
    const logLine = JSON.stringify(logEntry) + '\n';
    
    fs.appendFile(filepath, logLine, (err) => {
        if (err) {
            console.error('❌ Error saving to file:', err);
        } else {
            console.log(`💾 Data saved to ${filename}`);
        }
    });
}

// ======================
// SIMPLE PARSER (ZKTeco raw logs)
// ======================
function parseZKData(raw) {
    if (!raw) return [];

    const lines = raw.split('\n');
    const records = [];

    for (let line of lines) {
        line = line.trim();
        if (!line) continue;

        const parts = line.split('\t');
        if (parts.length >= 2) {
            records.push({
                id: parts[0],
                timestamp: parts[1],
                status: parts[2] || '0'
            });
        }
    }

    return records;
}

// ======================
// ADMS MAIN ENDPOINT
// ======================
app.all('/iclock/cdata', async (req, res) => {
    console.log("📡 ADMS Request received");

    const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);

    // ======================
    // LOG EACH RECORD SEPARATELY
    // ======================
    console.log("=".repeat(50));
    console.log("🔍 NEW DEVICE REQUEST:");
    console.log("📍 Device IP:", req.ip);
    console.log("📅 Timestamp:", new Date().toISOString());
    console.log("📄 Raw Data:");
    console.log(rawBody);
    console.log("=".repeat(50));

    const parsed = parseZKData(rawBody);

    // Log each parsed record
    if (parsed.length > 0) {
        console.log(`📊 Found ${parsed.length} records:`);
        parsed.forEach((record, index) => {
            console.log(`   ${index + 1}. Raw: "${record.raw}" | Time: ${record.timestamp}`);
        });
    } else {
        console.log("⚠️  No records parsed from raw data");
    }

    const payload = {
        device_ip: req.ip,
        query: req.query,
        headers: req.headers,
        raw: rawBody,
        parsed,
        received_at: new Date().toISOString()
    };

    // ======================
    // DUPLICATE PROTECTION
    // ======================
    const key = rawBody.substring(0, 100);

    if (!cache.has(key)) {
        cache.add(key);
        console.log("🆕 New data - processing...");

        // Save data to file
        saveDataToFile(payload);

        // Send data to Laravel
        if (parsed.length > 0) {
            sendToLaravel(payload);
        }

        // auto cleanup memory
        if (cache.size > 5000) {
            cache.clear();
            console.log("🧹 Cache cleared (5000+ items)");
        }

    } else {
        console.log("🔄 Duplicate data detected - skipped");
    }

    // ======================
    // IMPORTANT: fast response
    // ======================
    console.log("✅ Response sent: OK");
    res.send("OK");
});

// ======================
// HEALTH CHECK
// ======================
app.get('/health', (req, res) => {
    res.json({
        status: "OK",
        service: "ZKTeco ADMS Server",
        time: new Date().toISOString()
    });
});

// ======================
// START SERVER
// ======================
app.listen(PORT, () => {
    console.log(`🚀 ADMS Server running on port ${PORT}`);
    console.log(`📡 Endpoint: http://localhost:${PORT}/iclock/cdata`);
});
