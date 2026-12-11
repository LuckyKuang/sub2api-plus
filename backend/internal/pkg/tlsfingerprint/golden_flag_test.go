//go:build unit

package tlsfingerprint

import "flag"

// updateGolden rewrites generated golden files instead of only comparing them.
var updateGolden = flag.Bool("update", false, "rewrite generated golden files")
