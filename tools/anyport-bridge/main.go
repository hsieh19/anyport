package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"

	"bridgecore"
)

func main() {
	wsPort := flag.Int("ws", 8081, "WebSocket server port")
	udpPort := flag.Int("udp", 47808, "Local UDP port to listen")
	flag.Parse()

	srv, err := bridgecore.NewServer(*udpPort)
	if err != nil {
		log.Fatalf("Failed to start bridge server: %v", err)
	}
	defer srv.Close()

	log.Printf("Anyport Multi-Protocol Bridge started.")
	log.Printf("WebSocket: ws://127.0.0.1:%d/ws", *wsPort)
	log.Printf("UDP Global: 0.0.0.0:%d", *udpPort)

	http.HandleFunc("/ws", srv.HandleWebSocket)
	http.HandleFunc("/proxy", srv.HandleHTTPProxy)
	http.HandleFunc("/mqtt-tcp", srv.HandleMqttTCP)
	http.HandleFunc("/mqtt-tcp/", srv.HandleMqttTCP)
	log.Fatal(http.ListenAndServe(fmt.Sprintf(":%d", *wsPort), nil))
}
