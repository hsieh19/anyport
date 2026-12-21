package bridgecore

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestHandleHTTPProxy_ValidationAndForward(t *testing.T) {
	srv, err := NewServer(0)
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	defer srv.Close()

	// 上游测试服务
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte("echo:" + string(body)))
	}))
	defer upstream.Close()

	// 1. 非法 URL 应返回 400
	reqBad := httptest.NewRequest(http.MethodGet, "/proxy?url=ftp://invalid", nil)
	recBad := httptest.NewRecorder()
	srv.HandleHTTPProxy(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid url, got %d", recBad.Code)
	}

	// 2. 正常转发应透传状态码、Content-Type 和 Body
	reqOk := httptest.NewRequest(
		http.MethodPost,
		"/proxy?url="+upstream.URL+"/api/test",
		strings.NewReader("hello-ota"),
	)
	recOk := httptest.NewRecorder()
	srv.HandleHTTPProxy(recOk, reqOk)
	if recOk.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", recOk.Code)
	}
	if ct := recOk.Header().Get("Content-Type"); !strings.Contains(ct, "text/plain") {
		t.Fatalf("expected Content-Type text/plain, got %q", ct)
	}
	if got := recOk.Body.String(); got != "echo:hello-ota" {
		t.Fatalf("unexpected body: %q", got)
	}
}

func TestHandleWebSocket_ConcurrentWritesAndTCPReconnect(t *testing.T) {
	srv, err := NewServer(0)
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	defer srv.Close()

	// 启动一个本地 TCP Echo 服务
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("tcp listen failed: %v", err)
	}
	defer ln.Close()

	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				buf := make([]byte, 256)
				n, err := conn.Read(buf)
				if err == nil && n > 0 {
					_, _ = conn.Write(buf[:n])
				}
				// 写回一次后主动关闭，测试网桥 sessionConns 清理与后续重连
			}(c)
		}
	}()

	httpSrv := httptest.NewServer(http.HandlerFunc(srv.HandleWebSocket))
	defer httpSrv.Close()

	wsURL := "ws" + strings.TrimPrefix(httpSrv.URL, "http")
	ws, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("ws dial failed: %v", err)
	}
	defer ws.Close()

	// 并发发送 10 条 probe 请求，服务端将通过 go s.handleProbe 并发写回同一 WS 连接
	const probeCount = 10
	var clientWriteMu sync.Mutex
	var wg sync.WaitGroup
	for i := 0; i < probeCount; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			msg, _ := json.Marshal(Message{
				Type:     "probe",
				Protocol: "tcp",
				Target:   ln.Addr().String(),
				Id:       string(rune('a' + idx)),
			})
			clientWriteMu.Lock()
			err := ws.WriteMessage(websocket.TextMessage, msg)
			clientWriteMu.Unlock()
			if err != nil {
				t.Errorf("concurrent probe %d write failed: %v", idx, err)
			}
		}(i)
	}
	wg.Wait()

	// 验证收到全部 10 条 probe_res 响应
	receivedProbes := 0
	probeDeadline := time.Now().Add(3 * time.Second)
	for receivedProbes < probeCount && time.Now().Before(probeDeadline) {
		_ = ws.SetReadDeadline(probeDeadline)
		_, raw, err := ws.ReadMessage()
		if err != nil {
			t.Fatalf("read probe_res failed: %v", err)
		}
		var res map[string]any
		if err := json.Unmarshal(raw, &res); err == nil && res["type"] == "probe_res" {
			if res["status"] != "ok" {
				t.Fatalf("expected probe status ok, got %v", res)
			}
			receivedProbes++
		}
	}
	if receivedProbes != probeCount {
		t.Fatalf("expected %d probe_res, got %d", probeCount, receivedProbes)
	}

	// 顺序发送两次 TCP TX：第一次触发服务端回显并关闭连接，第二次应能自动重连成功
	for round := 0; round < 2; round++ {
		txMsg, _ := json.Marshal(Message{
			Type:     "tx",
			Protocol: "tcp",
			Target:   ln.Addr().String(),
			Payload:  "010300000001",
		})
		if err := ws.WriteMessage(websocket.TextMessage, txMsg); err != nil {
			t.Fatalf("round %d write failed: %v", round, err)
		}

		// 等待收到 rx 回显（可能伴随上一次连接关闭的 EOF ERROR 帧）
		deadline := time.Now().Add(2 * time.Second)
		gotEcho := false
		for time.Now().Before(deadline) {
			_ = ws.SetReadDeadline(deadline)
			_, raw, err := ws.ReadMessage()
			if err != nil {
				t.Fatalf("round %d read failed: %v", round, err)
			}
			var rx Message
			if err := json.Unmarshal(raw, &rx); err == nil && rx.Type == "rx" && rx.Payload == "010300000001" {
				gotEcho = true
				break
			}
		}
		if !gotEcho {
			t.Fatalf("round %d did not receive expected TCP echo", round)
		}
		// 给对端关闭留出极短窗口，触发 handleTCPRead 清理 sessionConns
		time.Sleep(50 * time.Millisecond)
	}
}
