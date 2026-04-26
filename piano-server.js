const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const dgram = require('dgram');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const udpServer = dgram.createSocket('udp4');

console.log('🎹 Piano Server Starting...');
console.log('- Web: http://localhost:3000');
console.log('- OSC: UDP 127.0.0.1:2346');

let wsClients = [];

wss.on('connection', (ws) => {
  console.log('🚀 Connected');
  wsClients.push(ws);
  ws.on('close', () => {
    wsClients = wsClients.filter(client => client !== ws);
  });
});

function parseOSC(buffer) {
  try {
    let offset = 0;
    let address = '';
    
    while (offset < buffer.length && buffer[offset] !== 0) {
      address += String.fromCharCode(buffer[offset]);
      offset++;
    }
    
    offset++;
    while (offset % 4 !== 0) offset++;
    
    const args = [];
    if (offset < buffer.length && buffer.length - offset >= 4) {
      const intValue = buffer.readInt32BE(offset);
      if (intValue >= 0 && intValue <= 127) {
        args.push(intValue);
      }
    }
    
    return { address, args };
  } catch (error) {
    return null;
  }
}

udpServer.on('message', (buffer) => {
  const oscMessage = parseOSC(buffer);
  if (oscMessage && oscMessage.args.length > 0) {
    console.log(`🎵 ${oscMessage.address} [${oscMessage.args.join(', ')}]`);
    wsClients.forEach(ws => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(oscMessage));
      }
    });
  }
});

udpServer.bind(2346, '127.0.0.1');

app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html>
<head>
    <title>Reverse Black Hole Piano</title>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
    <style>
        body { margin: 0; background: #000; color: white; font-family: Arial; }
        #status { position: absolute; top: 20px; left: 20px; z-index: 100; }
        #stats { position: absolute; top: 20px; right: 20px; z-index: 100; }
        .connected { color: #4ade80; }
        .disconnected { color: #ef4444; }
    </style>
</head>
<body>
    <div id="status">❌ DISCONNECTED</div>
    <div id="stats">Notes: <span id="noteCount">0</span></div>

    <script>
        let scene, camera, renderer, blackHole;
        let notes = [];
        let spin = 0;
        let connected = false;

        function init() {
            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x000815);
            
            camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
            camera.position.z = 25;
            
            renderer = new THREE.WebGLRenderer();
            renderer.setSize(window.innerWidth, window.innerHeight);
            document.body.appendChild(renderer.domElement);

            // Black hole center
            blackHole = new THREE.Group();
            const sphere = new THREE.Mesh(
                new THREE.SphereGeometry(0.3),
                new THREE.MeshBasicMaterial({ color: 0x000000 })
            );
            blackHole.add(sphere);

            // Colorful rings
            for (let i = 1; i <= 5; i++) {
                const ring = new THREE.Mesh(
                    new THREE.RingGeometry(i * 0.5, i * 0.5 + 0.1, 32),
                    new THREE.MeshBasicMaterial({
                        color: new THREE.Color().setHSL(i * 0.2, 0.8, 0.6),
                        transparent: true,
                        opacity: 0.4,
                        side: THREE.DoubleSide
                    })
                );
                ring.rotation.x = Math.PI / 2;
                blackHole.add(ring);
            }
            scene.add(blackHole);
        }

        function createNote(noteNum, velocity) {
            const hue = ((noteNum - 21) / 87) * 360;
            const color = new THREE.Color().setHSL(hue / 360, 0.9, 0.7);
            
            const note = new THREE.Mesh(
                new THREE.CylinderGeometry(0.05, 0.05, 0.2),
                new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.8 })
            );
            
            note.userData = {
                noteNum: noteNum,
                velocity: velocity,
                startTime: Date.now(),
                angle: ((noteNum - 21) / 87) * Math.PI * 2,
                active: true
            };
            
            scene.add(note);
            notes.push(note);
            
            console.log('🎵 Created note', noteNum, 'velocity', velocity);
        }

        function animate() {
            requestAnimationFrame(animate);
            
            spin += 0.01;
            blackHole.rotation.z = spin;
            
            const now = Date.now();
            
            // Update notes
            notes = notes.filter(note => {
                const data = note.userData;
                const age = now - data.startTime;
                const angle = data.angle + spin;
                const distance = age * 0.003 * (2 + data.velocity);
                
                if (distance > 20) {
                    scene.remove(note);
                    return false;
                }
                
                // Position
                note.position.x = Math.cos(angle) * distance;
                note.position.y = Math.sin(angle) * distance;
                
                // Stretch (reverse spaghettification!)
                const stretch = 1 + distance * 0.3;
                note.scale.set(1, 1, stretch);
                note.rotation.z = angle + Math.PI / 2;
                
                return true;
            });
            
            document.getElementById('noteCount').textContent = notes.length;
            renderer.render(scene, camera);
        }

        function connectWS() {
            const ws = new WebSocket('ws://' + window.location.host);
            
            ws.onopen = () => {
                console.log('🚀 Connected!');
                connected = true;
                document.getElementById('status').innerHTML = '<span class="connected">🚀 ACTIVE</span>';
            };
            
            ws.onmessage = (event) => {
                const osc = JSON.parse(event.data);
                const { address, args } = osc;
                
                if (address.match(/\\/Velocity\\d+/) && args[0] > 0) {
                    createNote(60 + Math.random() * 24, args[0] / 127);
                }
            };
            
            ws.onclose = () => {
                connected = false;
                document.getElementById('status').innerHTML = '<span class="disconnected">❌ DISCONNECTED</span>';
                setTimeout(connectWS, 3000);
            };
        }

        init();
        connectWS();
        animate();
    </script>
</body>
</html>
  `);
});

server.listen(3000, () => {
  console.log('🌌 Open: http://localhost:3000');
});