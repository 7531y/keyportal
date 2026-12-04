package router

import (
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-gonic/gin"
	"net/http"
	"net/url"
	"strings"
)

// Existing dashboard authentication carries the identity. Mutations also need
// JSON plus a non-simple custom header, and reject an explicit foreign Origin.
func kpMutationGuard(c *gin.Context) {
	if c.Request.Method == http.MethodGet {
		c.Next()
		return
	}
	if c.GetHeader("X-KeyPortal-Request") != "1" || !strings.HasPrefix(c.GetHeader("Content-Type"), "application/json") {
		c.AbortWithStatusJSON(403, gin.H{"success": false, "message": "Invalid dashboard request"})
		return
	}
	if origin := c.GetHeader("Origin"); origin != "" {
		parsed, err := url.Parse(origin)
		scheme := "http"
		if c.Request.TLS != nil {
			scheme = "https"
		}
		if err != nil || parsed.Host != c.Request.Host || parsed.Scheme != scheme || parsed.User != nil || parsed.Path != "" {
			c.AbortWithStatusJSON(403, gin.H{"success": false, "message": "Request origin is not allowed"})
			return
		}
	}
	c.Next()
}
func SetKeyPortalRouter(router *gin.Engine) {
	group := router.Group("/api/keyportal", middleware.DisableCache(), middleware.UserAuth(), kpMutationGuard)
	group.GET("/self", controller.KPGetSelf)
	group.PUT("/keys/limit", controller.KPUpdateKeyLimit)
	admin := group.Group("/admin", middleware.AdminAuth())
	admin.GET("/accounts", controller.KPAdminAccounts)
	admin.GET("/accounts/:id", controller.KPGetAccount)
	admin.POST("/enable", controller.KPAdminEnable)
	admin.POST("/credit", controller.KPAdminCredit)
	admin.POST("/freeze", controller.KPAdminFreeze)
	admin.POST("/prices", controller.KPAdminPrice)
	admin.POST("/release", controller.KPAdminRelease)
	admin.GET("/reconciliation/tasks/:id", controller.KPAdminReconcileTask)
	admin.POST("/reconciliation/preview", controller.KPAdminReconcilePreview)
	admin.POST("/reconciliation/apply", controller.KPAdminReconcileApply)
}
