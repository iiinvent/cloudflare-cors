package main

import "testing"

func TestProcessValidRequest(t *testing.T) {
	tests := []struct {
		name   string
		path   string
		query  string
		quest  string
		ok     bool
		status int
	}{
		{"valid basic", "/v1/proxy", "?quest=codetabs.com", "http://codetabs.com", true, 0},
		{"valid https", "/v1/proxy", "?quest=https://codetabs.com", "http://codetabs.com", true, 0},
		{"invalid path", "/", "?quest=codetabs.com", "", false, 400},
		{"missing quest", "/v1/proxy", "?q=codetabs.com", "", false, 400},
		{"wrong method", "/v1/proxy", "?quest=codetabs.com", "", false, 400},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := request{
				Method: "GET",
				Path:   tt.path,
				Query:  tt.query,
			}
			if tt.name == "wrong method" {
				req.Method = "POST"
			}

			res := process(req)

			if tt.ok {
				if !res.OK {
					t.Fatalf("expected OK, got not OK: %+v", res)
				}
				if res.TargetURL != tt.quest {
					t.Fatalf("expected target %q, got %q", tt.quest, res.TargetURL)
				}
			} else {
				if res.OK {
					t.Fatalf("expected not OK, got OK: %+v", res)
				}
				if res.Status != tt.status {
					t.Fatalf("expected status %d, got %d", tt.status, res.Status)
				}
			}
		})
	}
}
