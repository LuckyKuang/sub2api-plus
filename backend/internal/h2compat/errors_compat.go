package http2

import "errors"

// errResponseHeaderTimeout reports that no response HEADERS frame arrived within
// Transport.ResponseHeaderTimeout.
var errResponseHeaderTimeout = errors.New("http2: timeout awaiting response headers")
