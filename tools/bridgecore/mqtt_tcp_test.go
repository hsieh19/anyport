package bridgecore

import (
	"bytes"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestHandleMqttTCP_ValidationAndTunnel(t *testing.T) {
	srv, err := NewServer(0)
	if err != nil {
		t.Fatalf("NewServer failed: %v", err)
	}
	defer srv.Close()

	// 1. 缺少 target 返回 400
	reqBad := httptest.NewRequest(http.MethodGet, "/mqtt-tcp", nil)
	recBad := httptest.NewRecorder()
	srv.HandleMqttTCP(recBad, reqBad)
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for missing target, got %d", recBad.Code)
	}

	// 2. 启动本地模拟 TCP Broker，验证二进制帧双向透传与 Subprotocol 协商
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen tcp failed: %v", err)
	}
	defer ln.Close()

	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		buf := make([]byte, 128)
		n, err := conn.Read(buf)
		if err == nil && n > 0 {
			// 原样回传（模拟 MQTT CONNACK 等二进制报文）
			_, _ = conn.Write(buf[:n])
		}
	}()

	httpSrv := httptest.NewServer(http.HandlerFunc(srv.HandleMqttTCP))
	defer httpSrv.Close()

	wsURL := "ws" + strings.TrimPrefix(httpSrv.URL, "http") + "/mqtt-tcp?target=" + ln.Addr().String()
	dialer := websocket.Dialer{Subprotocols: []string{"mqtt"}}
	ws, resp, err := dialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("ws dial failed: %v", err)
	}
	defer ws.Close()

	if resp.Header.Get("Sec-WebSocket-Protocol") != "mqtt" {
		t.Fatalf("expected negotiated subprotocol 'mqtt', got %q", resp.Header.Get("Sec-WebSocket-Protocol"))
	}

	sampleMqttConnect := []byte{0x10, 0x0c, 0x00, 0x04, 'M', 'Q', 'T', 'T', 0x04, 0x02, 0x00, 0x3c, 0x00, 0x00}
	if err := ws.WriteMessage(websocket.BinaryMessage, sampleMqttConnect); err != nil {
		t.Fatalf("ws write failed: %v", err)
	}

	_ = ws.SetReadDeadline(time.Now().Add(2 * time.Second))
	msgType, got, err := ws.ReadMessage()
	if err != nil {
		t.Fatalf("ws read failed: %v", err)
	}
	if msgType != websocket.BinaryMessage || !bytes.Equal(got, sampleMqttConnect) {
		t.Fatalf("unexpected tunnel echo: type=%d got=%x", msgType, got)
	}
}
