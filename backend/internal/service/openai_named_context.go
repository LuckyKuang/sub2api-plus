package service

import (
	"errors"
	"net/http"

	"github.com/LuckyKuang/sub2api-plus/internal/openaiwire"
	"github.com/gin-gonic/gin"
)

const openAINamedContextRequiresTextCode = "named_context_requires_text"

type openAINamedContextError struct{ *openAIRequestTerminalError }

func (e *openAINamedContextError) Unwrap() error { return e.openAIRequestTerminalError }

// Adapt only the finalized HTTP Responses request for the credential owner.
// The same builder boundary covers ordinary HTTP, passthrough and WS bridging.
func adaptOpenAINamedContextForHTTPEndpoint(account *Account, targetURL string, body []byte) ([]byte, error) {
	if account == nil || !account.IsOpenAIApiKey() || isOfficialOpenAIModelsBaseURL(targetURL) {
		return body, nil
	}
	adapted, err := openaiwire.ConvertNamedContextToUserMessages(body)
	if err != nil {
		return nil, &openAINamedContextError{&openAIRequestTerminalError{cause: err}}
	}
	return adapted, nil
}

func openAINamedContextErrorFields(err error) gin.H {
	return gin.H{"type": "invalid_request_error", "code": openAINamedContextRequiresTextCode, "message": err.Error(), "param": "input"}
}

func writeOpenAINamedContextHTTPError(c *gin.Context, err error) {
	var contextErr *openAINamedContextError
	if c == nil || !errors.As(err, &contextErr) {
		return
	}
	MarkLocalOpenAIError(c)
	StopOpenAICompactSSEKeepaliveCommitted(c)
	payload := gin.H{"error": openAINamedContextErrorFields(contextErr)}
	if c.Writer.Written() {
		c.SSEvent("error", payload)
		c.Writer.Flush()
		return
	}
	c.JSON(http.StatusBadRequest, payload)
}
