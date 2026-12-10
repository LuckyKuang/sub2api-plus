package httpcommon

import "sort"

// headerEntry pairs the http.Header key with the lower-cased name sent on the wire.
type headerEntry struct {
	key   string
	lower string
}

// orderHeaderEntries sorts request headers into the captured order.
//
// Headers named in order keep that relative order. Headers the table does not
// know follow, sorted lexicographically so two identical requests always produce
// the same header block. A name may appear in both sets; the table wins.
func orderHeaderEntries(entries []headerEntry, order []string) {
	if len(order) == 0 {
		sort.Slice(entries, func(i, j int) bool { return entries[i].lower < entries[j].lower })
		return
	}
	rank := make(map[string]int, len(order))
	for i, name := range order {
		if _, seen := rank[name]; !seen {
			rank[name] = i
		}
	}
	sort.Slice(entries, func(i, j int) bool {
		ri, iRanked := rank[entries[i].lower]
		rj, jRanked := rank[entries[j].lower]
		switch {
		case iRanked && jRanked:
			return ri < rj
		case iRanked:
			return true
		case jRanked:
			return false
		default:
			return entries[i].lower < entries[j].lower
		}
	})
}
