// Require the packages we will use:
const http = require("http"),
    fs = require("fs")
    path = require("path");

// Pick a port. Also, get the main client file.
const port = 3456;
const file = "client.html";

// Listen for HTTP connections.  This is essentially a miniature static file server that only serves our one file, client.html, on port 3456:
const server = http.createServer(function (req, res) {
    // This callback runs when a new connection is made to our HTTP server.
    // Get the requested file's path.
    const filePath = path.join(__dirname, req.url);

    // When the requested file is the css, serve the css
    ext = path.extname(filePath).toLowerCase();
    if (ext=='.css'){
        fs.readFile("styles.css", function(err, data){
            res.writeHead(200, { "Content-Type": "text/css" });
            res.end(data);
        });
    }
    // otherwise, serve the client.
    else{
    fs.readFile(file, function (err, data) {
        // This callback runs when the client.html file has been read from the filesystem.
        if (err) return res.writeHead(500);
        res.writeHead(200);
        res.end(data);
    });}});
// start listening for connections on port port.
server.listen(port);

// Import Socket.IO and pass our HTTP server object to it.
const socketio = require("socket.io")(http, {wsEngine: 'ws'});

// Helper function. Takes: username. Returns: str: socket id.
function getSocketIDByUsername(username){
    res = Object.entries(users).find(([socketId, name]) => name === username);
    return (res !== undefined) ? res[0]: null;
}

// Helper function to add message reaction requirements to every chatroom message.
function emit_message(source, text){
    // add an object containing the reaction counts for this message.
    message_rxns[message_id] = {"❤️":0, "👍🏽":0, "✅":0, "❌":0, "❕":0};
    // send the message out to the client. 
    source.emit('message_to_client', {message:text,
                                      message_id:message_id,
                                      reactions:message_rxns[message_id]});
    // increment the message id, since a new message was sent. 
    message_id += 1;
}

var users = {}; // {socketid:username format}
var rooms = []; // [{name:str, owner:username, users:[username0, username1, ...], bans:[socketid0, socketid1, ...]}]
var room_id = 0; // We join/leave rooms by id instead of name to enable room name changing.
var room_passwords = {}; // room passwords deserve a seperate storage space for security. {room_name: str}
var message_id = 0; // for messages. Every message gets a unique id.
var users_typing = {}; // {roomID:[users]} format
var message_rxns = {}; // {id: {rxn1:count, rxn2:count, ...}}

// Attach our Socket.IO server to our HTTP server to listen
const io = socketio.listen(server);

// connection handlers
io.sockets.on("connection", function (socket) {
    // This callback runs when a new Socket.IO connection is established.
    // update the server log
    console.log("new connection: "+socket.id);
    // send the information back to the client. 
    socket.emit("new_connection", {rooms: rooms,
                                    socketid: socket.id});
    // Handle client disconnection
    socket.on('disconnect', function(){
        // Update the server log.
        console.log(socket.id + " has disconnected.");
        // for each room the user owned, transfer ownership to a user in that room, or 
        // delete the room.
        rooms.forEach(room => {
            if (room['owner'] == socket.id){
                if (room['users'].length >= 2){
                    room['owner'] = getSocketIDByUsername(room['users'].find(username => username != users[socket.id]));

                }}});
        // at this point, no rooms are owned by the user unless they're about to be empty, so delete those rooms.
        rooms = rooms.filter(room => room['owner'] != socket.id); 

        // remove the user from any room the user is connected to.
        rooms.forEach(room => {
            if (room['users'].includes(users[socket.id])){
                // remove the user from the room representation.
                room['users'] = room['users'].filter(user => user != users[socket.id]); 
                // update the relevant room information. 
                io.to(room['id']).emit('join_room_acknowledgement', {room:room});
                // tell the users in the room that the user has disconnected.
                emit_message(io.to(room['id']), users[socket.id] + " has disconnected.");
                // update the room users listing on the client side.
                io.to(room['id']).emit('users_present', {users: room['users']});}});
        // delete the user from our {socketid:username} mapping.
        delete users[socket.id];
        // update the room listing to reflect any closed rooms.
        io.sockets.emit('populate_rooms', {rooms:rooms});
    });

    // Handle username proposal.
    socket.on("propose_username", function(data){
        // update the server logs.
        console.log("[" + socket.id + "] " + "proposed username:" + data['username'])
        // If the username already exists, reject the proposition.
        if (Object.values(users).includes(data['username'])){
            // tell the client and update the server log.
            socket.emit("username_acknowledgement", {status:"rejected"});
            console.log("    Username rejected.")
            return;
        }
        // update the server log.
        console.log("    Username approved.");
        
        // tell the client that the username was approved. provide relevant information.
        socket.emit("username_acknowledgement", {status:"approved", username: data['username']});
        //Update the username in all the rooms.
        // get the old username
        old_username = users[socket.id];
        // set the new username
        users[socket.id] = data['username'];
        rooms.forEach(room => {
        // For each room containing the user (known by previous username)
            if (room['users'].includes(old_username)){
                // get rid of the old username.
                room['users'] = room['users'].filter(user => user != old_username);
                // add the new username
                room['users'].push(data['username']);
                // update the relevant room information
                io.to(room['id']).emit('join_room_acknowledgement', {room:room});
                // tell the room that the user has changed their name.
                emit_message(io.to(room['id']), old_username + " is now " + data['username']);
                // update the users listing.
                io.to(room['id']).emit('users_present', {users: room['users']});}});
    });

    // Handles typing indicator
    socket.on('typing', function(data){
        // removed from log to decrease noise. left in code for possible revisions.
        // console.log("[" + socket.id + "] " + "typing status changed");
        // get the room that the current user is in. this is only ever 0 or 1 rooms.
        room = rooms.find(room => room['users'].includes(users[socket.id]));
        // if the client is "authenticated" before the server restarts, then not checking this
        // can crash the server. 
        if (room == undefined) return;
        // if the room id isn't represented in the users_typing object, represent it.
        if (!(room['id'] in users_typing)) users_typing[room['id']] = [];
        // appropriatley modify the representation of this room's typing users. 
        if (data['status']) users_typing[room['id']].push(users[socket.id]);
        else users_typing[room['id']] = users_typing[room['id']].filter(name => name != users[socket.id]);
        
        // tell the users about all the typing users in this room.
        io.to(room['id']).emit("users_typing", {users: users_typing[room['id']]});        
    });

    // Handles reaction updating.
    socket.on("onReact", function(data){
        // update the server log
        console.log("[" + socket.id + "] " + "has reacted "+ data['reaction'] + " to a message: " + data['mid']);
        // get the room that this socket is connected to.
        room = rooms.find(room => room['users'].includes(users[socket.id]));
        // update the count. Conveniently, onReact being set to false requires 
        // it to have been set to true. Hence, we can decide between adding and subtracting.
        message_rxns[data['mid']][data['reaction']] += (data['status']) ? 1: -1;
        // update the reactions on the client side.
        io.to(room['id']).emit('updateReactions', {'message_id':data['mid'],
                                    'reactions':message_rxns[data['mid']]});
    });

    // Handles messages to the server
    socket.on('message_to_server', function (data) {
        // This callback runs when the server receives a new message from the client.
        // update the server log
        console.log("[" + socket.id + "] " + "sent a message to " + data['message_target'] + ": " + data['message']);
        
        // find the one room that the socket is connected to.
        let room_name = null;
        rooms.forEach(room => {
            if (room['users'].includes(users[socket.id])){
                room_name = room['name'];
                room_id = room['id']}});
        // update the server log.
        console.log('    in: ' + room_name);
        // associate message reactions with this new message.
        message_rxns[message_id] = {"❤️":0, "👍🏽":0, "✅":0, "❌":0, "❕":0};
        // ensure a room was found.
        if (room_name === null) return;
        // post the message to all users if the message WAS to all users.
        if (data['message_target'] == "All Users") emit_message(io.to(room_id), '[' + users[socket.id] + '] ' + data['message']);
    
        // otherwise, we need to send the message to one and only one user.
        else {
            // get the message target's socketid. the message target is provided as a username.
            target_id = getSocketIDByUsername(data['message_target']);
            // get the socket associated with that socketid from socketio.sockets.sockets
            target = io.sockets.sockets.find(socket => socket['id']==target_id);
            // send both the message transmitter and the message reciever the message. 
            emit_message(target, '[' + users[socket.id] + '] to [' + data['message_target'] +  ']: ' + data['message']);
            emit_message(socket, '[' + users[socket.id] + '] to [' + data['message_target'] +  ']: ' + data['message']);
        }
        // increment the message id, to maintain message id uniqueness.
        message_id += 1;
    });
    
    // Handles joining a room.
    socket.on('join_room', function (data){
        // update the server log.
        console.log("[" + socket.id + "] " + " attempting to join: " + data['room_name']);
        // get the room name.
        room_name = data['room_name'];
        // find the room with that name.
        room = rooms.find(room => room.name === room_name)
        // ensure a room is found
        if (room===undefined) return;
        // don't allow the user in if they're banned.
        if (room['bans'].includes(socket.id)) return;

        // remove the user from any room the user is connected to.
        rooms.forEach(room => {
            // if the user is in the room
            if (room['users'].includes(users[socket.id])){
                // remove the user from the room representation
                room['users'] = room['users'].filter(user => user != users[socket.id]); 
                // update the room's clients room information.
                io.to(room['id']).emit('join_room_acknowledgement', {room:room});
                // tell the room the user disconnected.
                emit_message(io.to(room['id']), users[socket.id] + " has disconnected.");
                // update the room client's room client representation.
                io.to(room['id']).emit('users_present', {users: room['users']});}});

        // add the user to the room
        room['users'].push(data['username']);
        // join the client to the room.
        socket.join(room['id']);
        // update the client's room representation.
        io.to(room['id']).emit("join_room_acknowledgement", {room: room});
        
        // clear messages from user
        socket.emit("clear_messages", {});

        // broadcast to all connected clients in the room
        emit_message(io.to(room['id']), data['username'] + ' joined.');
    });

    // Handles new rooms.
    socket.on('new_room', function (data){
        // update the server log
        console.log("[" + socket.id + "] " + "creating a new room...");
        // create the default room name
        room_name = data['username']+"'s room";
        // ensure that the room name doesn't already exist.
        x = rooms.find(room => room.name === room_name);
        // Tell the user that the room name is already taken and return.
        if ( x !== undefined) {socket.emit("Room Creation Error:", {message: "Please configure your default room before making a new one."});return;}
        // create a new room 
        room = {'name':room_name,
                'owner':socket.id,
                'privacy':false,
                'users':[],
                'bans':[],
                'id':room_id};
        // increment the room id
        room_id += 1;
        // add the room to the rooms representation.
        rooms.push(room);
        // update the room password. 
        room_passwords[room_id] = null;
        // update all socket's rooms representation.
        io.sockets.emit('populate_rooms', {rooms:rooms});
});
    // Handles room privacy.
    socket.on('room_privacy', function(data){
        // assumes data = {room_name: str}
        // sends back: data = {password:str}

        // update the server log.
        console.log("[" + socket.id + "] " + "Attempting to change the room privacy to " + data['privacy']);
        // get the room name
        room_name = data['room_name'];
        // find the room with that room name
        room = rooms.find(room => room.name === room_name);
        // ensure a room was found. 
        if ( room == undefined) return;
        // get the room id 
        room_id = room['id'];
        // Ensure this client has permission to alter this room.
        if (socket.id != room['owner']) return; 
        // update the room privacy
        room['privacy'] = data['privacy'];
        // if the room privacy was turn on and there isn't already a password, make one. passwords don't need to be that strong here.
        if (room['privacy'] && room_passwords[room_id]==null) room_passwords[room_id] = parseInt(Math.random()*10000); 
        // update the room privacy on the client side. 
        socket.emit('room_privacy_ack', {password: room_passwords[room_id]});
        // update the room listing for all the users.
        io.sockets.emit('populate_rooms', {rooms:rooms});
    });

    // handles joining a room with a password
    socket.on('join_room_password', function(data){
        // update the server log.
        console.log("[" + socket.id + "] " + "attempting to join " + data['room_name'] + " with password: " + data['password']);
        // Owner can always join own room. Otherwise, password is required.
        room = rooms.find(room => room.name === data['room_name']);
        // ensure a room was found.
        if (room == undefined) return;
        // get the room id.
        room_id = room['id'];
        // Approve the request if the owner is the client or if the password is correct. Reject otherwise. 
        socket.emit((rooms.find(room => room.name== data['room_name'])['owner'] == socket.id || room_passwords[room_id] == data['password']) ? "password_approved": "password_denied", {});
    });

    // Handles kicking users.
    socket.on('kick', function(data){
        // command issuer must be room owner.
        console.log("[" + socket.id + "] " + "kicking: " + data['kick_username']);
        // find the room with this room name and owned by this owner. 
        room = rooms.find(room => room.owner === socket.id && room.name==data['room_name']);
        // ensure a room was found.
        if (room == undefined) return;
        // Ensure target user is in the room.        
        if (!room['users'].includes(data['kick_username'])) return;

        //kick the user from the room.
        // get the socketid of the user to kick.
        entry = Object.entries(users).find(([socketId, name]) => name === data['kick_username']);
        // get the socket associated with that socketid
        target = io.sockets.sockets.find(socket => socket['id']==entry[0]);
        // kick the socket from the room.
        target.leave(room['id']);
        // tell the client they were kicked.
        target.emit("kicked", {});
        // remove the user form the room.
        room['users'] = room['users'].filter(name => name != users[socket.id]);
        // tell the room a user was kicked.
        emit_message(io.to(room['id']), users[socket.id] + " was kicked.");
        // update the room information appropriately. 
        io.to(room['id']).emit('join_room_acknowledgement', {room:room});
    });

    // handle banning users.
    socket.on('ban', function(data){
        // command issuer must be room owner.
        console.log("[" + socket.id + "] " + "banning: " + data['ban_username']);
        // find the room of this connection.
        room = rooms.find(room => room.owner === socket.id && room.name==data['room_name']);
        if (room == undefined) return;

        // Ensure target user is in the room.
        if (!room['users'].includes(data['ban_username'])) return;

        //ban the user from the room.
        // get the socketid of the user to ban.
        entry = Object.entries(users).find(([socketId, name]) => name === data['ban_username']);
        // get the socket of that socketid.
        target = io.sockets.sockets.find(socket => socket['id']==entry[0]);
        // remove the socket from the room.
        target.leave(room['id']);
        // update the client that they were banned.
        target.emit("banned", {});
        // update the room reprensetation's ban list.
        room['bans'].push(target.id);
        // tell the room a user was banned.
        emit_message(io.to(room['id']), users[socket.id] + " was banned.");
        // update the room information. 
        io.to(room['id']).emit('join_room_acknowledgement', {room:room});
    });
    // handle changing the room name.
    socket.on('change_room_name', function(data){
        console.log("[" + socket.id + "] " + "changing room name to: " + data['new_room_name']);
        // command issuer must be room owner. The old room name must exist too.
        room = rooms.find(room => room.owner === socket.id && room.name==data['old_room_name']);
        if (room == undefined) return;
        // set the new room name
        room['name'] = data['new_room_name'];
        // update everyone.
        io.to(room['id']).emit('join_room_acknowledgement', {room:room});
        // update the room listing for all connected clients.
        io.sockets.emit('populate_rooms', {rooms:rooms});
    });
});