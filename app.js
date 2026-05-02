const express = require('express');
const app = express()

const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 8080 });

let state = {
    url: "http://v2r.c6-play.site/【ヲタ芸】DNA.mp4",
    isPlaying: false,
    currentTime: 0,
    lastUpdateTime: Date.now(),
    message: '',
    userId: ''
}

let userMap = new Map();
let hostId = 'chinaklp'

app.use(express.static('public'));
// Parse JSON request bodies for POST /api/video
app.use(express.json());

app.get('/api/video', (req, res) => {
    res.json({
        url: state.url,
    })
})

app.get('/api/progress', (req, res) => {
    res.json({
        time: state.currentTime || 0
    })
})

app.post('/api/video', (req, res) => {
    // Guard against missing/invalid JSON body
    if (!req.body || typeof req.body.url !== 'string') {
        return res.status(400).json({ success: false, error: 'Invalid request body, expected { url: string }' });
    }

    state.url = req.body.url;
    res.json({ success: true, url: state.url });

    console.log('Url changed: ' + state.url);
})

app.post('/api/progress', (req, res) => {
    state.currentTime = req.body.time;

    res.json({ success: true });
})

app.listen(3000);

function broadcast(data) {
    wss.clients.forEach(client => {
        if (client.readyState === 1) {
            client.send(JSON.stringify(data))
        }
    })
}

wss.on('connection', (ws, req) => {
    const query = new URL(req.url, `http://${req.headers.host || 'localhost'}`).searchParams;

    ws.userId = query.get('userId');
    if(userMap.has(ws.userId)){
        ws.send(JSON.stringify({
            type: 'error',
            message: 'User ID already exists'
        }))
        ws.close();
        return;
    }

    ws.send(JSON.stringify({
        type: 'sync',
        state: state,
        isHost: ws.userId === hostId
    }))

    userMap.set(ws.userId, ws)
    console.log('User connected: ' + ws.userId);

    // Welcome message
    state.userId = 'system'
    state.message = ws.userId + '加入';
    broadcast({type: 'chat', state: state});
    state.userId = '';
    state.message = '';

    ws.on('message', (message) => {
        let data;

        try {
            const raw = Buffer.isBuffer(message) ? message.toString() : String(message);
            data = JSON.parse(raw);
        } catch (err) {
            console.error('Invalid WS message:', err);
            return;
        }

        if(data.type === 'chat'){
            console.log(data.state.userId + ': ' + data.state.message);
            state.message = data.state.message;
            state.userId = data.state.userId;

            broadcast({type: 'chat', state: state});

            state.message = '';
            state.userId = '';

        }

        if ((data.state?.userId) !== hostId) return;

        if(data.type === 'play'){
            state.isPlaying = true;
            state.currentTime = data.state.currentTime;
            state.lastUpdateTime = Date.now();

            broadcast({type: 'play', state: state});
        }

        if(data.type === 'pause'){
            state.isPlaying = false;
            state.currentTime = data.state.currentTime;

            broadcast({type: 'pause', state: state});
        }

        if(data.type === 'seeked'){
            state.currentTime = data.state.currentTime;
            state.lastUpdateTime = Date.now();

            broadcast({type: 'seek', state: state});
        }
    })

    ws.on('close', () => {
        userMap.forEach((value, key) => {
            if(value === ws){
                userMap.delete(key);
                console.log('Connection closed: ' + key);
            }
        })
    })
})