package bridgecore

import (
	"crypto/tls"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// HandleMqttTCP 处理浏览器 mqtt.js 通过 WebSocket 隧道连接原生 TCP/TLS MQTT Broker (1883/8883)
// 支持路由 /mqtt-tcp?target=host:port[&tls=1] 或 /mqtt-tcp/host:port
func (s *Server) HandleMqttTCP(w http.ResponseWriter, r *http.Request) {
	target := strings.TrimSpace(r.URL.Query().Get("target"))
	if target == "" {
		target = strings.TrimPrefix(r.URL.Path, "/mqtt-tcp/")
		target = strings.TrimSpace(target)
	}
	if target == "" || target == "/mqtt-tcp" {
		http.Error(w, "missing target host:port", http.StatusBadRequest)
		return
	}

	if _, _, err := net.SplitHostPort(target); err != nil {
		http.Error(w, "invalid target host:port", http.StatusBadRequest)
		return
	}

	useTLS := r.URL.Query().Get("tls") == "1"
	var tcpConn net.Conn
	var dialErr error
	dialer := &net.Dialer{Timeout: 8 * time.Second}
	if useTLS {
		tcpConn, dialErr = tls.DialWithDialer(dialer, "tcp", target, &tls.Config{MinVersion: tls.VersionTLS12})
	} else {
		tcpConn, dialErr = dialer.Dial("tcp", target)
	}
	if dialErr != nil {
		log.Printf("[MQTT-TCP] Dial %s failed: %v", target, dialErr)
		http.Error(w, dialErr.Error(), http.StatusBadGateway)
		return
	}

	// 协商 mqtt.js 浏览器客户端携带的 Subprotocol（如 mqtt / mqttv3.1）
	subprotocols := websocket.Subprotocols(r)
	up := websocket.Upgrader{
		CheckOrigin:  func(r *http.Request) bool { return true },
		Subprotocols: subprotocols,
	}
	wsConn, err := up.Upgrade(w, r, nil)
	if err != nil {
		_ = tcpConn.Close()
		log.Printf("[MQTT-TCP] WS Upgrade error: %v", err)
		return
	}

	log.Printf("[MQTT-TCP] Tunnel established: %s <-> %s (tls=%v)", r.RemoteAddr, target, useTLS)

	var closeOnce sync.Once
	closeBoth := func() {
		closeOnce.Do(func() {
			_ = tcpConn.Close()
			_ = wsConn.Close()
		})
	}
	defer closeBoth()

	var wg sync.WaitGroup
	wg.Add(2)

	// WS -> TCP
	go func() {
		defer wg.Done()
		defer closeBoth()
		for {
			msgType, data, err := wsConn.ReadMessage()
			if err != nil {
				return
			}
			if msgType != websocket.BinaryMessage && msgType != websocket.TextMessage {
				continue
			}
			if _, err := tcpConn.Write(data); err != nil {
				return
			}
		}
	}()

	// TCP -> WS
	go func() {
		defer wg.Done()
		defer closeBoth()
		buf := make([]byte, 4096)
		for {
			n, err := tcpConn.Read(buf)
			if n > 0 {
				if wErr := wsConn.WriteMessage(websocket.BinaryMessage, buf[:n]); wErr != nil {
					return
				}
			}
			if err != nil {
				if err != io.EOF {
					log.Printf("[MQTT-TCP] TCP read closed (%s): %v", target, err)
				}
				return
			}
		}
	}()

	wg.Wait()
	log.Printf("[MQTT-TCP] Tunnel closed: %s <-> %s", r.RemoteAddr, target)
}
