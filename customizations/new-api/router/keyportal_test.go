package router

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestKeyPortalMutationGuard(t *testing.T) {
	cases := []struct {
		name, method, origin, contentType, header string
		want                                      int
	}{
		{"same origin JSON", "POST", "http://localhost:5400", "application/json", "1", 204},
		{"authenticated CLI without origin", "POST", "", "application/json", "1", 204},
		{"cross origin", "POST", "https://attacker.invalid", "application/json", "1", 403},
		{"wrong scheme", "POST", "https://localhost:5400", "application/json", "1", 403},
		{"origin userinfo", "POST", "http://user@localhost:5400", "application/json", "1", 403},
		{"missing custom header", "POST", "http://localhost:5400", "application/json", "", 403},
		{"simple form request", "POST", "http://localhost:5400", "application/x-www-form-urlencoded", "1", 403},
		{"read is exempt", "GET", "", "", "", 204},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			router := gin.New()
			router.Any("/check", kpMutationGuard, func(c *gin.Context) { c.Status(204) })
			req := httptest.NewRequest(tc.method, "http://localhost:5400/check", nil)
			req.Header.Set("Origin", tc.origin)
			req.Header.Set("Content-Type", tc.contentType)
			req.Header.Set("X-KeyPortal-Request", tc.header)
			out := httptest.NewRecorder()
			router.ServeHTTP(out, req)
			if out.Code != tc.want {
				t.Fatalf("status %d, want %d", out.Code, tc.want)
			}
		})
	}
}
