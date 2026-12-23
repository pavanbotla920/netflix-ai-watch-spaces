
import { useEffect, useState } from "react";
import socket from "./socket";

function App() {
    const [connectionStatus, setConnectionStatus] = useState("Connecting...");

    useEffect(() => {
        // Listen for successful connection
        socket.on("connect", () => {
            console.log("Connected to Socket.IO server:", socket.id);
            setConnectionStatus("Connected to server");
        });

        // Listen for connection errors
        socket.on("connect_error", (error) => {
            console.error("Socket connection error:", error.message);
            setConnectionStatus("Connection failed");
        });

        // Start the connection
        socket.connect();

        // Cleanup when component unmounts
        return () => {
            socket.off("connect");
            socket.off("connect_error");
            socket.disconnect();
        };
    }, []);

    return (
        <div style={{ padding: "30px", fontFamily: "Arial" }}>
            <h1>Netflix AI Watch Spaces</h1>

            <h2>Real-Time Connection Test</h2>

            <p>
                Server Status: <strong>{connectionStatus}</strong>
            </p>
        </div>
    );
}

export default App;
