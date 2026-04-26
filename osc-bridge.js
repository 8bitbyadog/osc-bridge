// OSC to WebSocket Bridge
// Run this with: node osc-bridge.js

const WebSocket = require('ws');
const dgram = require('dgram');

// Create WebSocket server on port 8080
const wss = new WebSocket.Server({ port: 8080 });

// Create UDP socket to listen for OSC messages on port 2346
const udpServer = dgram.createSocket('udp4');

console.log('OSC to WebSocket Bridge starting...');
console.log('- WebSocket server listening on ws://127.0.0.1:8080');
console.log('- UDP server listening for OSC on 127.0.0.1:2346');

let wsClients = [];

// WebSocket server handling
wss.on('connection', function connection(ws) {
  console.log('WebSocket client connected');
  wsClients.push(ws);
  
  ws.on('close', () => {
    console.log('WebSocket client disconnected');
    wsClients = wsClients.filter(client => client !== ws);
  });
  
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

// Simple OSC parser (enhanced implementation)
function parseOSC(buffer) {
  try {
    let offset = 0;
    
    // Read OSC address (null-terminated string, padded to 4-byte boundary)
    let address = '';
    while (offset < buffer.length && buffer[offset] !== 0) {
      address += String.fromCharCode(buffer[offset]);
      offset++;
    }
    
    // Skip null terminator and padding to 4-byte boundary
    offset++; // skip null terminator
    while (offset % 4 !== 0) offset++;
    
    // Read type tag string (starts with comma)
    let typeTag = '';
    if (offset < buffer.length && buffer[offset] === 44) { // comma ','
      offset++; // skip comma
      while (offset < buffer.length && buffer[offset] !== 0) {
        typeTag += String.fromCharCode(buffer[offset]);
        offset++;
      }
      // Skip null terminator and padding
      offset++; // skip null terminator
      while (offset % 4 !== 0) offset++;
    }
    
    console.log(`Parsing: address="${address}", typeTag="${typeTag}", remaining bytes: ${buffer.length - offset}`);
    
    // Parse arguments based on type tags
    const args = [];
    for (let i = 0; i < typeTag.length; i++) {
      const type = typeTag[i];
      
      if (type === 'f') { // float
        if (offset + 4 <= buffer.length) {
          const floatValue = buffer.readFloatBE(offset);
          args.push(floatValue);
          offset += 4;
          console.log(`  Parsed float: ${floatValue}`);
        } else {
          console.log(`  Not enough bytes for float at offset ${offset}`);
        }
      } else if (type === 'i') { // int
        if (offset + 4 <= buffer.length) {
          const intValue = buffer.readInt32BE(offset);
          args.push(intValue);
          offset += 4;
          console.log(`  Parsed int: ${intValue}`);
        } else {
          console.log(`  Not enough bytes for int at offset ${offset}`);
        }
      } else if (type === 's') { // string
        let str = '';
        const startOffset = offset;
        while (offset < buffer.length && buffer[offset] !== 0) {
          str += String.fromCharCode(buffer[offset]);
          offset++;
        }
        args.push(str);
        // Skip null terminator and padding
        offset++; // skip null terminator
        while (offset % 4 !== 0) offset++;
        console.log(`  Parsed string: "${str}"`);
      } else {
        console.log(`  Unknown type tag: ${type}`);
      }
    }
    
    // If no type tag found, try to parse as a simple value
    if (typeTag === '' && offset < buffer.length) {
      console.log('No type tag found, trying to parse remaining data...');
      
      // Try to parse as int or float
      if (buffer.length - offset >= 4) {
        const intValue = buffer.readInt32BE(offset);
        const floatValue = buffer.readFloatBE(offset);
        
        console.log(`  Trying int: ${intValue}, float: ${floatValue}`);
        
        // Use int if it seems reasonable for MIDI (0-127), otherwise try float
        if (intValue >= 0 && intValue <= 127) {
          args.push(intValue);
        } else if (floatValue >= 0 && floatValue <= 127) {
          args.push(floatValue);
        } else {
          args.push(intValue); // Default to int
        }
      }
    }
    
    console.log(`Final result: address="${address}", args=[${args.join(', ')}]`);
    return { address, args };
    
  } catch (error) {
    console.error('OSC parsing error:', error);
    console.log('Buffer hex:', buffer.toString('hex'));
    return null;
  }
}

// UDP server handling OSC messages
udpServer.on('message', (buffer, remote) => {
  console.log(`Received OSC from ${remote.address}:${remote.port}, ${buffer.length} bytes`);
  
  // Parse OSC message
  const oscMessage = parseOSC(buffer);
  
  if (oscMessage) {
    console.log(`OSC: ${oscMessage.address} [${oscMessage.args.join(', ')}]`);
    
    // Send to all connected WebSocket clients
    wsClients.forEach(ws => {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(oscMessage));
        } catch (error) {
          console.error('Error sending to WebSocket client:', error);
        }
      }
    });
  } else {
    console.log('Failed to parse OSC message');
    console.log('Raw buffer:', buffer.toString('hex'));
  }
});

udpServer.on('error', (err) => {
  console.error('UDP server error:', err);
});

udpServer.on('listening', () => {
  const address = udpServer.address();
  console.log(`UDP server listening on ${address.address}:${address.port}`);
  console.log('\nReady to receive OSC messages from Ableton Live!');
  console.log('Make sure Ableton is sending OSC to 127.0.0.1:2346');
});

// Bind UDP server to port 2346
udpServer.bind(2346, '127.0.0.1');

// Handle process termination
process.on('SIGINT', () => {
  console.log('\nShutting down OSC bridge...');
  udpServer.close();
  wss.close();
  process.exit(0);
});