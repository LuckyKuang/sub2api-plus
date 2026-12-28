// Render the selected source's existing GoReleaser release templates offline.
package main

import (
	"bytes"
	"encoding/json"
	"os"
	"text/template"
)

func main() {
	var data struct {
		Templates map[string]string
		Env       map[string]string
		Tag       string
		Version   string
	}
	if err := json.NewDecoder(os.Stdin).Decode(&data); err != nil {
		panic(err)
	}
	result := map[string]string{}
	for name, source := range data.Templates {
		t, err := template.New(name).Option("missingkey=error").Parse(source)
		if err != nil {
			panic(err)
		}
		var output bytes.Buffer
		if err := t.Execute(&output, data); err != nil {
			panic(err)
		}
		result[name] = output.String()
	}
	if err := json.NewEncoder(os.Stdout).Encode(result); err != nil {
		panic(err)
	}
}
