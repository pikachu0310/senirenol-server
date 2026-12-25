package integrationtests

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"gotest.tools/v3/assert"
)

func registerUser(t *testing.T, name string) string {
	t.Helper()

	rec := doRequest(t, "POST", "/api/v1/users", "")
	assert.Equal(t, rec.Code, 200)
	uid := unmarshalResponse(t, rec)["id"].(string)
	rec = doRequest(t, "POST", "/api/v1/users/update", fmt.Sprintf(`{"user_id":%q,"user_name":%q}`, uid, name))
	assert.Equal(t, rec.Code, 200)

	return uid
}

func TestChart_Difficulty(t *testing.T) {
	// 0 (Past) は正しい難易度
	rec := doRequest(t, "POST", "/api/v1/charts", `{"beatmap_id":"songP_past","song_name":"Song P","difficulty":0}`)
	assert.Equal(t, rec.Code, 200)
	// 未指定は受け付けない
	rec = doRequest(t, "POST", "/api/v1/charts", `{"beatmap_id":"songP_none","song_name":"Song P"}`)
	assert.Equal(t, rec.Code, 400)
	// DBに入らない長さは400
	rec = doRequest(t, "POST", "/api/v1/charts", fmt.Sprintf(`{"beatmap_id":%q,"song_name":"Song P","difficulty":1}`, strings.Repeat("a", 129)))
	assert.Equal(t, rec.Code, 400)
}

func TestUser_UpdateAndNotFound(t *testing.T) {
	uid := registerUser(t, "Carol")
	// 同じ名前での更新も成功する
	rec := doRequest(t, "POST", "/api/v1/users/update", fmt.Sprintf(`{"user_id":%q,"user_name":"Carol"}`, uid))
	assert.Equal(t, rec.Code, 200)
	// 空白だけの名前は受け付けない
	rec = doRequest(t, "POST", "/api/v1/users/update", fmt.Sprintf(`{"user_id":%q,"user_name":" 　"}`, uid))
	assert.Equal(t, rec.Code, 400)

	const unknown = "00000000-0000-4000-8000-000000000000"
	rec = doRequest(t, "POST", "/api/v1/users/update", fmt.Sprintf(`{"user_id":%q,"user_name":"X"}`, unknown))
	assert.Equal(t, rec.Code, 404)
	rec = doRequest(t, "GET", "/api/v1/users/"+unknown, "")
	assert.Equal(t, rec.Code, 404)
	assert.Assert(t, !strings.Contains(rec.Body.String(), "sql"))
}

func TestScore_Invalid(t *testing.T) {
	uid := registerUser(t, "Dave")
	rec := doRequest(t, "POST", "/api/v1/charts", `{"beatmap_id":"songV_future","song_name":"Song V","difficulty":2}`)
	assert.Equal(t, rec.Code, 200)

	for name, tc := range map[string]struct {
		body string
		code int
	}{
		"zero score":    {fmt.Sprintf(`{"user_id":%q,"beatmap_id":"songV_future","score":0}`, uid), 200},
		"negative":      {fmt.Sprintf(`{"user_id":%q,"beatmap_id":"songV_future","score":-1}`, uid), 400},
		"negative miss": {fmt.Sprintf(`{"user_id":%q,"beatmap_id":"songV_future","score":1,"miss":-1}`, uid), 400},
		"unknown chart": {fmt.Sprintf(`{"user_id":%q,"beatmap_id":"nope","score":1}`, uid), 400},
		"unknown user":  {`{"user_id":"nope","beatmap_id":"songV_future","score":1}`, 400},
	} {
		rec := doRequest(t, "POST", "/api/v1/scores", tc.body)
		assert.Equal(t, rec.Code, tc.code, name)
	}
}

// 全譜面のランキングは、譜面を1つずつ聞いた結果と同じになる
func TestRanking_AllMatchesSingle(t *testing.T) {
	rec := doRequest(t, "POST", "/api/v1/charts", `{"beatmap_id":"songT_future","song_name":"Song T","difficulty":2}`)
	assert.Equal(t, rec.Code, 200)
	rec = doRequest(t, "POST", "/api/v1/charts", `{"beatmap_id":"songT_empty","song_name":"Song T","difficulty":1}`)
	assert.Equal(t, rec.Code, 200)
	for _, name := range []string{"Tie", "Tie", "Ann", "Zed"} {
		uid := registerUser(t, name)
		// 譜面IDの大文字小文字が違っても、同じ譜面として数える
		rec = doRequest(t, "POST", "/api/v1/scores", fmt.Sprintf(`{"user_id":%q,"beatmap_id":"SONGT_future","score":900000}`, uid))
		assert.Equal(t, rec.Code, 200)
	}

	for _, limit := range []int{1, 3, 100} {
		var all []json.RawMessage
		rec = doRequest(t, "GET", fmt.Sprintf("/api/v1/charts/ranking?limit=%d", limit), "")
		assert.Equal(t, rec.Code, 200)
		assert.NilError(t, json.Unmarshal(rec.Body.Bytes(), &all))
		assert.Assert(t, len(all) >= 2)
		for _, raw := range all {
			var chart struct {
				BeatmapID string `json:"beatmap_id"`
			}
			assert.NilError(t, json.Unmarshal(raw, &chart))
			rec = doRequest(t, "GET", fmt.Sprintf("/api/v1/charts/ranking?beatmap_id=%s&limit=%d", chart.BeatmapID, limit), "")
			assert.Equal(t, strings.TrimSpace(rec.Body.String()), "["+string(raw)+"]")
		}
	}
}

func TestIndexPage(t *testing.T) {
	rec := doRequest(t, "GET", "/", "")
	assert.Equal(t, rec.Code, 200)
	assert.Assert(t, strings.Contains(rec.Body.String(), "Senirenol Bloom"))
}
