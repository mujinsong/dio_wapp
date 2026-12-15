package middleware

import (
	"context"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

func CORS(allowedOrigins map[string]struct{}) app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		origin := strings.TrimSpace(string(c.Request.Header.Peek("Origin")))
		if origin == "" {
			c.Next(ctx)
			return
		}

		_, allowed := allowedOrigins[origin]
		if !allowed {
			if string(c.Method()) == consts.MethodOptions {
				c.AbortWithStatus(consts.StatusForbidden)
				return
			}
			c.Next(ctx)
			return
		}

		c.Response.Header.Set("Access-Control-Allow-Origin", origin)
		c.Response.Header.Set("Vary", "Origin")
		c.Response.Header.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		c.Response.Header.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		c.Response.Header.Set("Access-Control-Expose-Headers", "X-Request-ID, Content-Disposition")
		c.Response.Header.Set("Access-Control-Max-Age", "600")

		if string(c.Method()) == consts.MethodOptions {
			c.AbortWithStatus(consts.StatusNoContent)
			return
		}
		c.Next(ctx)
	}
}
