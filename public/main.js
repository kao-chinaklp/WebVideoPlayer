let player;
let url;
let isPlaying = false;
let isSeeking = false;
let lastIntent = 'seeking';
let isHost = false;
let isLogin = false;
let progressIntervalId = null;

let userInput = '';
let ws = null;

window.addEventListener('DOMContentLoaded', async () => {
    const videoElement = document.getElementById('my-player');

    if (!videoElement) {
        console.error('Video element #my-player was not found.');
        return;
    }

    // Initialize the login UI
    document.getElementById('usernameInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            handleLogin();
        }
    });

    player = videojs(videoElement);

    document.getElementById('changeVideo').style.display = (isHost ? 'flex' : 'none');

    // Attach player event listeners
    player.on('loadedmetadata', async () => {
        await getProgress();
        
        // If it's a host, initiate the timed upload progress
        if (isHost && !progressIntervalId) {
            progressIntervalId = setInterval(() => {
                fetch('/api/progress', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        time: player.currentTime(),
                    })
                })
            }, 1000);
        }
    })

    player.on('play', () => {
        if(isSeeking) return;
        ws.send(JSON.stringify({
            type: 'play',
            state: {
                isPlaying: true,
                currentTime: player.currentTime(),
                lastUpdateTime: Date.now(),
                userId: userInput
            }
        }))
        isPlaying = true;
        lastIntent = 'play';
    });

    player.on('pause', () => {
        if(isSeeking) return;
        lastIntent = 'pause';

        setTimeout(() => {
            if(!isSeeking && lastIntent === 'pause'){
                isPlaying = false;
                ws.send(JSON.stringify({
                    type: 'pause',
                    state: {
                        isPlaying: false,
                        currentTime: player.currentTime(),
                        lastUpdateTime: Date.now(),
                        userId: userInput
                    }
                }));
            }
        }, 250);
    });

    player.on('seeked', () => {
        ws.send(JSON.stringify({
            type: 'seeked',
            state: {
                isPlaying: isPlaying,
                currentTime: player.currentTime(),
                lastUpdateTime: Date.now(),
                userId: userInput
            }
        }));
        lastIntent = 'seeked';

        isSeeking = false;
    });

    player.on('seeking', () => {
        isSeeking = true;
        lastIntent = 'seeking';
    })

    const input = document.getElementById('message-input');
    input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;

        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    })
});

document.addEventListener('visibilitychange', () => {
    if(!document.hidden && isLogin) {
        getProgress();
    }
})

function handleLogin() {
    const input = document.getElementById('usernameInput');
    const username = input.value.trim();
    
    if (!username) {
        showLoginError('用户名不能为空');
        return;
    }
    
    if (username.length > 20) {
        showLoginError('用户名不能超过20个字符');
        return;
    }
    
    userInput = username;

    try {
        ws = new WebSocket(`ws://localhost:8080/?userId=${userInput}`);
        
        ws.onopen = () => {
            console.log('WebSocket 已连接');
        };
        
        ws.onerror = () => {
            showLoginError('连接失败，请检查服务器');
        };
        
        ws.onmessage = handleWebSocketMessage;
        ws.onclose = () => {
            console.log('WebSocket 已断开');
        };
    } catch (error) {
        showLoginError('连接错误: ' + error.message);
    }
}

function showLoginError(message) {
    document.getElementById('loginError').textContent = message;
}

function closeLoginModal() {
    document.getElementById('loginModal').style.display = 'none';
}

async function handleWebSocketMessage(message) {
    const data = JSON.parse(message.data);

    if (data.type === 'sync') {
        isHost = data.isHost;
        player.controls(true)

        if (!isHost) {
            player.controlBar.progressControl.hide()
            player.controlBar.playToggle.hide()
        }

        const changeVideoBtn = document.getElementById('changeVideo');
        changeVideoBtn.style.display = isHost ? 'block' : 'none';

        // Successfully logged in
        closeLoginModal();

        isLogin = true;

        await getVideo();

        // If the identity changes from host to non host, stop the timer
        if (!isHost && progressIntervalId) {
            clearInterval(progressIntervalId);
            progressIntervalId = null;
        }

        syncVideo(data.state);
    }

    if (data.type === 'play') {
        player.currentTime(data.state.currentTime);
        player.play();
    }

    if (data.type === 'pause') {
        player.pause();
    }

    if (data.type === 'seek') {
        player.currentTime(data.state.currentTime);
    }

    if (data.type === 'error') {
        // If the login mode box still displays, it indicates a login error
        if (document.getElementById('loginModal').style.display !== 'none') {
            showLoginError(data.message);
            // Clear the input box and WS connection, allowing the user to re-enter
            document.getElementById('usernameInput').value = '';
            if (ws) ws.close();
            ws = null;
        } else {
            window.alert(data.message);
        }
    }

    if (data.type === 'chat' && isLogin) {
        addChatMessage(data.state.message, data.state.userId);
    }
}

async function getVideo() {
    try {
        const res = await fetch('/api/video');
        const data = await res.json();
        player.src({ src: data.url, type: 'video/mp4' });
        url = data.url;
    } catch (error) {
        console.error(error);
    }
}

async function getProgress(){
    try{
        const res = await fetch('/api/progress');
        const data = await res.json();

        player.currentTime(data.time);
    } catch(error) {
        console.error(error);
    }
}

function openModal() {
    document.getElementById('modal').style.display = 'flex';
}

async function submitUrl() {
    const url = document.getElementById('urlInput').value

    await fetch('/api/video', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({url}),
    })

    await getVideo();

    document.getElementById('modal').style.display = 'none';
}



function syncVideo(state) {
    const delay = (Date.now() - state.lastUpdateTime) / 1000;
    const correctedTime = state.currentTime + delay;

    if(Math.abs(player.currentTime() - correctedTime) > 0.5) {
        player.currentTime(correctedTime);
    }

    if(state.isPlaying){
        player.play()
    } else {
        player.pause();
    }
}

// Chat functionality implementation
function addChatMessage(message, userId) {
    const msg = document.createElement('div');

    if(userId === 'system'){
        msg.className = 'message system';
    } else if(userId === userInput){
        msg.className = 'message me';
    } else {
        msg.className = 'message other';
    }

    msg.textContent = userId + ':\n' + message;

    const box = document.querySelector('.sidebar-chats');
    box.appendChild(msg);

    box.scrollTop = box.scrollHeight;
}

function sendMessage() {
    const input = document.getElementById('message-input');
    const message = input.value.trim();

    if(!message) return;

    ws.send(JSON.stringify({
        type: 'chat',
        state: {
            userId: userInput,
            message: message
        }
    }))

    input.value = '';
}
