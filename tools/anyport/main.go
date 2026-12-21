package main

import (
	"embed"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"bridgecore"
)

//go:embed all:dist
var distFS embed.FS

func main() {
	port := flag.Int("port", 8081, "Local HTTP & WebSocket server port")
	udpPort := flag.Int("udp", 47808, "Local UDP port to listen for BACnet")
	autoOpen := flag.Bool("open", true, "Automatically open browser at startup")
	flag.Parse()

	srv, err := bridgecore.NewServer(*udpPort)
	if err != nil {
		log.Fatalf("Failed to start bridge server: %v", err)
	}
	defer srv.Close()

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", srv.HandleWebSocket)
	mux.HandleFunc("/proxy", srv.HandleHTTPProxy)
	mux.HandleFunc("/mqtt-tcp", srv.HandleMqttTCP)
	mux.HandleFunc("/mqtt-tcp/", srv.HandleMqttTCP)

	feFS, err := fs.Sub(distFS, "dist")
	if err != nil {
		log.Fatalf("Failed to load embedded frontend: %v", err)
	}
	mux.Handle("/", spaHandler(feFS))

	serverAddr := fmt.Sprintf("127.0.0.1:%d", *port)
	url := fmt.Sprintf("http://%s", serverAddr)

	fmt.Println("=============================================================")
	fmt.Println("              Anyport - 多协议工业调试平台                   ")
	fmt.Println("=============================================================")
	fmt.Printf(" 服务地址: %s\n", url)
	fmt.Printf(" 网桥服务: ws://%s/ws\n", serverAddr)
	fmt.Printf(" UDP 监听: 0.0.0.0:%d\n", *udpPort)
	fmt.Println(" 按 Ctrl+C 退出程序")
	fmt.Println("=============================================================")

	if *autoOpen {
		go func() {
			time.Sleep(300 * time.Millisecond)
			openBrowser(url)
		}()
	}

	listener, err := net.Listen("tcp", fmt.Sprintf(":%d", *port))
	if err != nil {
		log.Fatalf("Failed to listen on port %d: %v", *port, err)
	}
	log.Fatal(http.Serve(listener, mux))
}

// spaHandler 处理 SPA 单页应用路由：如果静态资源存在则直接返回，否则返回 index.html
func spaHandler(fSys fs.FS) http.Handler {
	fileServer := http.FileServer(http.FS(fSys))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := strings.TrimPrefix(r.URL.Path, "/")
		if path == "" {
			path = "index.html"
		}

		f, err := fSys.Open(path)
		if err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}

		indexFile, err := fSys.Open("index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer indexFile.Close()

		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.Copy(w, indexFile)
	})
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		log.Printf("自动打开浏览器失败，请手动访问: %s (原因: %v)", url, err)
	}
}
