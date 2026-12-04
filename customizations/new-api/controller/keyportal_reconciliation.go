package controller

import (
	"errors"
	"net/http"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

func KPAdminReconcileTask(c *gin.Context) {
	var task model.KPTask
	if len(c.Param("id")) > 64 || model.DB.First(&task, "id = ?", c.Param("id")).Error != nil {
		kpError(c, 404, errors.New("Task not found"))
		return
	}
	var user model.User
	var history []model.KPReconciliation
	if model.DB.First(&user, task.UserID).Error != nil || model.DB.Where("task_id = ?", task.ID).Order("id desc").Limit(100).Find(&history).Error != nil {
		kpError(c, 500, errors.New("Unable to read reconciliation history"))
		return
	}
	c.JSON(200, gin.H{"success": true, "data": gin.H{"task": task, "upstream_id": task.UpstreamID, "customer": gin.H{"id": user.Id, "username": user.Username, "display_name": user.DisplayName}, "history": history}})
}

func KPAdminReconcilePreview(c *gin.Context) {
	var cmd model.KPReconcileCommand
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8192)
	if c.ShouldBindJSON(&cmd) != nil {
		kpError(c, 400, errors.New("Invalid reconciliation request"))
		return
	}
	preview, err := model.KPPreviewReconciliation(cmd)
	if err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true, "data": preview})
}

func KPAdminReconcileApply(c *gin.Context) {
	var cmd model.KPReconcileCommand
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8192)
	if c.ShouldBindJSON(&cmd) != nil {
		kpError(c, 400, errors.New("Invalid reconciliation request"))
		return
	}
	result, err := model.KPApplyReconciliation(cmd, c.GetInt("id"))
	if err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true, "data": result})
}
