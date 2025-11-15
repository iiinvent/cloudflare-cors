package main

import (
	"encoding/json"
	"strings"
)

type request struct {
	Method string `json:"method"`
	Path   string `json:"path"`
	Query  string `json:"query"`
}

type response struct {
	OK        bool   `json:"ok"`
	Status    int    `json:"status,omitempty"`
	Error     string `json:"error,omitempty"`
	TargetURL string `json:"target,omitempty"`
}

// static buffer shared with the host (JavaScript) via linear memory
var buf [64 * 1024]byte

// main is required for TinyGo, even if empty
func main() {}

//export Handle
func Handle(n uint32) uint32 {
	if n > uint32(len(buf)) {
		n = uint32(len(buf))
	}

	in := buf[:n]
	var req request
	_ = json.Unmarshal(in, &req)

	res := process(req)

	out, _ := json.Marshal(res)
	if len(out) > len(buf) {
		out = out[:len(buf)]
	}
	copy(buf[:], out)
	return uint32(len(out))
}

func process(req request) response {
	const validFormat = "Bad request, valid format is 'api.codetabs.com/v1/{service}?{param}=value' .Please read our docs at https://codetabs.com"

	// basic validation similar to Router
	method := strings.ToUpper(req.Method)
	if method != "GET" {
		return response{
			OK:     false,
			Status: 400,
			Error:  validFormat,
		}
	}

	path := normalizePath(req.Path)
	if len(path) < 2 || path[0] != "v1" {
		return response{
			OK:     false,
			Status: 400,
			Error:  validFormat,
		}
	}

	quest := extractQuestParam(req.Query)
	if quest == "" || len(path) != 2 {
		return response{
			OK:     false,
			Status: 400,
			Error:  validFormat,
		}
	}

	normalized := "http://" + removeProtocolFromURL(quest)

	return response{
		OK:        true,
		TargetURL: normalized,
	}
}

func normalizePath(p string) []string {
	p = strings.ToLower(p)
	parts := strings.Split(p, "/")
	if len(parts) == 0 {
		return parts
	}
	parts = parts[1:]
	if len(parts) > 0 && parts[len(parts)-1] == "" {
		parts = parts[:len(parts)-1]
	}
	return parts
}

func extractQuestParam(rawQuery string) string {
	q := strings.TrimPrefix(rawQuery, "?")
	if q == "" {
		return ""
	}
	pairs := strings.Split(q, "&")
	for _, pair := range pairs {
		if pair == "" {
			continue
		}
		kv := strings.SplitN(pair, "=", 2)
		if len(kv) != 2 {
			continue
		}
		key := kv[0]
		value := kv[1]
		if key == "quest" {
			return value
		}
	}
	return ""
}

// removeProtocolFromURL mirrors the behavior of RemoveProtocolFromURL in _utils
func removeProtocolFromURL(url string) string {
	if strings.HasPrefix(url, "https://") {
		return url[8:]
	}
	if strings.HasPrefix(url, "https:/") {
		return url[7:]
	}
	if strings.HasPrefix(url, "http://") {
		return url[7:]
	}
	if strings.HasPrefix(url, "http:/") {
		return url[6:]
	}
	return url
}
