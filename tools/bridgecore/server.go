package bridgecore

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// Message 定义前端与网桥之间的 WebSocket JSON 协议结构
type Message struct {
	Type     string `json:"type"`     // "tx", "rx", "probe", "probe_res"
	Protocol string `json:"protocol"` // "udp", "tcp"
	Target   string `json:"target"`   // Device IP:Port
	Payload  string `json:"payload"`  // Hex string or error message
	Id       string `json:"id"`       // Request tracking ID
}

// wsClient 对 gorilla/websocket.Conn 包装互斥写锁，防止多协程并发 WriteMessage 触发 panic
type wsClient struct {
	conn    *websocket.Conn
	writeMu sync.Mutex
}

func (c *wsClient) writeText(data []byte) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	return c.conn.WriteMessage(websocket.TextMessage, data)
}

func (c *wsClient) writeJSON(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return c.writeText(data)
}

// Server 封装多协议本地网桥核心（WebSocket TCP/UDP 转发 + HTTP 反向代理）
type Server struct {
	udpConn   *net.UDPConn
	clients   map[*wsClient]bool
	clientsMu sync.Mutex
	upgrader  websocket.Upgrader
	closed    chan struct{}
	closeOnce sync.Once
}

// NewServer 初始化 UDP 监听并启动广播分发协程
func NewServer(udpPort int) (*Server, error) {
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf(":%d", udpPort))
	if err != nil {
		return nil, fmt.Errorf("resolve UDP addr: %w", err)
	}

	udpConn, err := net.ListenUDP("udp", addr)
	if err != nil {
		return nil, fmt.Errorf("listen UDP: %w", err)
	}

	s := &Server{
		udpConn: udpConn,
		clients: make(map[*wsClient]bool),
		upgrader: websocket.Upgrader{
			CheckOrigin: func(r *http.Request) bool { return true },
		},
		closed: make(chan struct{}),
	}

	go s.readUDPAndBroadcast()
	return s, nil
}

// Close 关闭网桥服务及底层 UDP 套接字
func (s *Server) Close() error {
	var err error
	s.closeOnce.Do(func() {
		close(s.closed)
		if s.udpConn != nil {
			err = s.udpConn.Close()
		}
	})
	return err
}

// HandleHTTPProxy 处理局域网网关 HTTP 代理请求（支持 120s 大文件 OTA 上传与 Content-Type 透传）
func (s *Server) HandleHTTPProxy(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Target-Url")
	w.Header().Set("Access-Control-Allow-Private-Network", "true")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	targetURL := r.URL.Query().Get("url")
	if targetURL == "" {
		targetURL = r.Header.Get("X-Target-Url")
	}
	if !strings.HasPrefix(targetURL, "http://") && !strings.HasPrefix(targetURL, "https://") {
		http.Error(w, `{"ok":false,"error":"invalid_target_url"}`, http.StatusBadRequest)
		return
	}

	var bodyBytes []byte
	if r.Body != nil {
		bodyBytes, _ = io.ReadAll(r.Body)
		_ = r.Body.Close()
	}

	req, err := http.NewRequest(r.Method, targetURL, bytes.NewReader(bodyBytes))
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()), http.StatusBadGateway)
		return
	}
	req.ContentLength = int64(len(bodyBytes))
	if ct := r.Header.Get("Content-Type"); ct != "" {
		req.Header.Set("Content-Type", ct)
	}

	client := &http.Client{Timeout: 120 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"ok":false,"error":%q}`, err.Error()), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	if ct := resp.Header.Get("Content-Type"); ct != "" {
		w.Header().Set("Content-Type", ct)
	} else {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

// HandleWebSocket 处理 WebSocket 会话（含私有 TCP 连接池与 UDP 广播接收）
func (s *Server) HandleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("WS Upgrade error: %v", err)
		return
	}
	defer conn.Close()

	client := &wsClient{conn: conn}
	sessionConns := make(map[string]net.Conn)
	var sessionMu sync.Mutex

	s.clientsMu.Lock()
	s.clients[client] = true
	s.clientsMu.Unlock()

	log.Printf("New client connected: %s", conn.RemoteAddr())

	defer func() {
		s.clientsMu.Lock()
		delete(s.clients, client)
		s.clientsMu.Unlock()

		sessionMu.Lock()
		for target, tConn := range sessionConns {
			log.Printf("Closing session TCP connection to %s", target)
			_ = tConn.Close()
		}
		sessionMu.Unlock()

		log.Printf("Client disconnected: %s", conn.RemoteAddr())
	}()

	for {
		_, msgData, err := conn.ReadMessage()
		if err != nil {
			break
		}

		var msg Message
		if err := json.Unmarshal(msgData, &msg); err != nil {
			log.Printf("JSON unmarshal error: %v", err)
			continue
		}

		if msg.Type == "probe" {
			go s.handleProbe(client, msg)
			continue
		}

		if msg.Type == "tx" {
			data, err := hex.DecodeString(msg.Payload)
			if err != nil {
				continue
			}

			if isTCPMessage(msg) {
				s.handleTCPTx(client, msg, data, sessionConns, &sessionMu)
			} else {
				targetAddr, _ := net.ResolveUDPAddr("udp", msg.Target)
				if targetAddr != nil {
					_, _ = s.udpConn.WriteToUDP(data, targetAddr)
					log.Printf("Forwarded UDP TX to %s (len=%d)", msg.Target, len(data))
				}
			}
		}
	}
}

func isTCPMessage(msg Message) bool {
	if msg.Protocol == "tcp" {
		return true
	}
	if msg.Protocol == "" && msg.Target != "" {
		_, portStr, _ := net.SplitHostPort(msg.Target)
		return portStr == "502" || portStr == "503" || portStr == "5020"
	}
	return false
}

func (s *Server) handleProbe(client *wsClient, msg Message) {
	log.Printf("Probing target: %s [%s]", msg.Target, msg.Protocol)
	timeout := 3 * time.Second
	var probeErr error
	if msg.Protocol == "tcp" {
		d := &net.Dialer{Timeout: timeout}
		tConn, dErr := d.Dial("tcp", msg.Target)
		if dErr == nil {
			_ = tConn.Close()
		}
		probeErr = dErr
	} else {
		_, probeErr = net.ResolveUDPAddr("udp", msg.Target)
	}

	status := "ok"
	errMsg := ""
	if probeErr != nil {
		status = "error"
		errMsg = probeErr.Error()
		log.Printf("Probe FINISHED for %s: %v", msg.Target, probeErr)
	} else {
		log.Printf("Probe SUCCESS for %s", msg.Target)
	}

	_ = client.writeJSON(map[string]any{
		"type":    "probe_res",
		"id":      msg.Id,
		"target":  msg.Target,
		"status":  status,
		"message": errMsg,
	})
}

func (s *Server) handleTCPTx(
	client *wsClient,
	msg Message,
	data []byte,
	sessionConns map[string]net.Conn,
	sessionMu *sync.Mutex,
) {
	sessionMu.Lock()
	tConn, exists := sessionConns[msg.Target]
	if !exists {
		log.Printf("[%s] Dialing NEW TCP target: %s", client.conn.RemoteAddr(), msg.Target)
		var dialErr error
		tConn, dialErr = net.DialTimeout("tcp", msg.Target, 3*time.Second)
		if dialErr != nil {
			sessionMu.Unlock()
			log.Printf("TCP Dial error: %v", dialErr)
			_ = client.writeJSON(Message{Type: "rx", Target: msg.Target, Payload: "ERROR: " + dialErr.Error()})
			return
		}
		sessionConns[msg.Target] = tConn
		go handleTCPRead(tConn, client, msg.Target, func() {
			sessionMu.Lock()
			if sessionConns[msg.Target] == tConn {
				delete(sessionConns, msg.Target)
			}
			sessionMu.Unlock()
		})
	}
	sessionMu.Unlock()

	_ = tConn.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if _, err := tConn.Write(data); err != nil {
		log.Printf("TCP Write error: %v", err)
		_ = tConn.Close()
		sessionMu.Lock()
		if sessionConns[msg.Target] == tConn {
			delete(sessionConns, msg.Target)
		}
		sessionMu.Unlock()
	} else {
		log.Printf("Forwarded TCP TX to %s (len=%d)", msg.Target, len(data))
	}
}

func handleTCPRead(tcpConn net.Conn, client *wsClient, target string, onExit func()) {
	defer func() {
		_ = tcpConn.Close()
		onExit()
		log.Printf("[Reader] Routine stopped for %s", target)
	}()

	buf := make([]byte, 2048)
	for {
		_ = tcpConn.SetReadDeadline(time.Now().Add(15 * time.Second))
		n, err := tcpConn.Read(buf)
		if err != nil {
			log.Printf("TCP Read error from %s: %v", target, err)
			_ = client.writeJSON(Message{
				Type:     "rx",
				Protocol: "tcp",
				Target:   target,
				Payload:  "ERROR: " + err.Error(),
			})
			return
		}

		resp := Message{
			Type:     "rx",
			Protocol: "tcp",
			Target:   target,
			Payload:  hex.EncodeToString(buf[:n]),
		}
		if err := client.writeJSON(resp); err != nil {
			log.Printf("WS response write failed: %v", err)
			return
		}
	}
}

func (s *Server) readUDPAndBroadcast() {
	buf := make([]byte, 2048)
	for {
		n, addr, err := s.udpConn.ReadFromUDP(buf)
		if err != nil {
			select {
			case <-s.closed:
				return
			default:
				log.Printf("UDP Read error: %v", err)
				continue
			}
		}

		respData, err := json.Marshal(Message{
			Type:    "rx",
			Target:  addr.String(),
			Payload: hex.EncodeToString(buf[:n]),
		})
		if err != nil {
			continue
		}

		s.clientsMu.Lock()
		snapshot := make([]*wsClient, 0, len(s.clients))
		for c := range s.clients {
			snapshot = append(snapshot, c)
		}
		s.clientsMu.Unlock()

		for _, client := range snapshot {
			if err := client.writeText(respData); err != nil {
				log.Printf("WS Write error: %v", err)
				_ = client.conn.Close()
				s.clientsMu.Lock()
				delete(s.clients, client)
				s.clientsMu.Unlock()
			}
		}
	}
}
