import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
    autoConnect: false,
    transports: ["websocket"],
});

export const connectSocket = () => {
    socket.auth = { token: localStorage.getItem("token") };
    socket.connect();
};

export default socket;
