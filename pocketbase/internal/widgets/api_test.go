package widgets

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
)

func TestWidgetLifecycle(t *testing.T) {
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	migrations, _ := filepath.Abs("../../pb_migrations")
	hooks, _ := filepath.Abs("../../pb_hooks")
	jsvm.MustRegister(app, jsvm.Config{MigrationsDir: migrations, HooksDir: hooks})
	Register(app)
	if err := app.Bootstrap(); err != nil {
		t.Fatal(err)
	}
	defer app.ResetBootstrapState()
	if err := app.RunAllMigrations(); err != nil {
		t.Fatal(err)
	}
	save := func(name string, data map[string]any) *core.Record {
		t.Helper()
		c, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatal(err)
		}
		r := core.NewRecord(c)
		for k, v := range data {
			r.Set(k, v)
		}
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	user := func(email string) *core.Record {
		return save("users", map[string]any{"email": email, "password": "Widget-tests-123", "passwordConfirm": "Widget-tests-123", "timezone": "Europe/Moscow"})
	}
	parent, outsider := user("owner@example.test"), user("outsider@example.test")
	family := save("families", map[string]any{"name": "Widgets", "slug": "widgets", "owner_user": parent.Id, "timezone": "Europe/Moscow"})
	member := func(role, user string) *core.Record {
		return save("family_members", map[string]any{"family": family.Id, "user": user, "role": role, "display_name": role, "active": true})
	}
	owner, child, other := member("owner", parent.Id), member("child", ""), member("adult", outsider.Id)
	router, err := apis.NewRouter(app)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.OnServe().Trigger(&core.ServeEvent{App: app, Router: router}); err != nil {
		t.Fatal(err)
	}
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path string, u *core.Record, key string, body map[string]string, want int) map[string]any {
		t.Helper()
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(method, "/api/familytime/widgets/"+path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		if u != nil {
			token, _ := u.NewAuthToken()
			req.Header.Set("Authorization", token)
		}
		req.Header.Set("X-Widget-Key", key)
		res := httptest.NewRecorder()
		mux.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, res.Code, want, res.Body)
		}
		var out map[string]any
		json.Unmarshal(res.Body.Bytes(), &out)
		return out
	}
	setup := map[string]string{"family": family.Id, "member": child.Id}
	call("POST", "devices", outsider, "", setup, 403)
	call("POST", "devices", parent, "", map[string]string{"family": family.Id, "member": other.Id}, 403)
	d := call("POST", "devices", parent, "", setup, 200)
	exchange := map[string]string{"code": d["code"].(string)}
	key := call("POST", "exchange", nil, "", exchange, 200)["key"].(string)
	call("POST", "exchange", nil, "", exchange, 401)
	// Only the same installation can recover a lost successful exchange response.
	resumable := call("POST", "devices", parent, "", setup, 200)
	retry := map[string]string{"code": resumable["code"].(string), "proof": "8f63042c-ebda-4a2d-b1ab-4839853d4c40"}
	first := call("POST", "exchange", nil, "", retry, 200)["key"]
	if second := call("POST", "exchange", nil, "", retry, 200)["key"]; first != second {
		t.Fatal("recovery rotated key")
	}
	call("GET", "today", nil, first.(string), nil, 200)
	call("POST", "exchange", nil, "", map[string]string{"code": retry["code"], "proof": "559dd1c4-5c0e-466d-ad1d-734d9dd76549"}, 401)
	call("POST", "exchange", nil, "", map[string]string{"code": retry["code"]}, 401)
	call("DELETE", "devices/"+resumable["id"].(string), parent, "", nil, 204)
	call("POST", "exchange", nil, "", retry, 401)
	call("GET", "today", nil, d["code"].(string), nil, 401)
	at := time.Now().UTC().Add(20 * time.Minute)
	for _, v := range []string{"family", "adults", "private"} {
		i := save("items", map[string]any{"family": family.Id, "kind": "event", "created_by": owner.Id, "participants": []string{child.Id}, "category": "family", "priority": "normal", "visibility": v, "start_at": at, "end_at": at.Add(time.Hour), "timezone": "Europe/Moscow", "title": v})
		if rows, _ := app.FindRecordsByFilter("item_occurrences", "item='"+i.Id+"'", "", 1, 0); len(rows) == 0 {
			save("item_occurrences", map[string]any{"family": family.Id, "item": i.Id, "kind": "event", "title_snapshot": v, "category_snapshot": "family", "status": "todo", "start_at": at, "end_at": at.Add(time.Hour)})
		}
	}
	data := call("GET", "today", nil, key, nil, 200)
	rows := data["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["title"] != "family" {
		t.Fatal(data)
	}
	if data["agenda"] != nil {
		t.Fatal("compact contract changed")
	}
	large := call("GET", "today?size=large", nil, key, nil, 200)
	agenda, ok := large["agenda"].(map[string]any)
	if !ok || agenda["child"] != true {
		t.Fatal("missing child agenda")
	}
	next := agenda["next"].([]any)
	if len(next) != 1 || next[0].(map[string]any)["href"] != rows[0].(map[string]any)["href"] {
		t.Fatal(agenda)
	}
	// A past assignment remains reviewable for its parent, never for a child.
	for _, spec := range []struct{ title, assignee, status string }{
		{"Подтвердить", child.Id, "done"}, {"Дело ребёнка", child.Id, "assigned"}, {"Чужое дело", other.Id, "assigned"},
	} {
		due := time.Now().UTC().AddDate(0, 0, -2)
		i := save("items", map[string]any{"family": family.Id, "kind": "assignment", "created_by": owner.Id,
			"assignees": []string{spec.assignee}, "category": "home", "priority": "high", "approval_required": true,
			"visibility": "family", "due_at": due, "timezone": "Europe/Moscow", "title": spec.title,
			"description": "  Взять   список ", "location_text": "Дома",
			"checklist_json": []map[string]string{{"id": "x", "title": "Первый"}, {"id": "y", "title": "Второй"}}})
		found, err := app.FindRecordsByFilter("item_occurrences", "item='"+i.Id+"'", "", 1, 0)
		if err != nil {
			t.Fatal(err)
		}
		if len(found) == 0 {
			save("item_occurrences", map[string]any{"family": family.Id, "item": i.Id, "kind": "assignment", "title_snapshot": spec.title, "category_snapshot": "home", "status": spec.status, "due_at": due, "checklist_done_json": []string{"x"}})
		} else {
			found[0].Set("status", spec.status)
			found[0].Set("checklist_done_json", []string{"x"})
			if err := app.Save(found[0]); err != nil {
				t.Fatal(err)
			}
		}
	}
	childDay := call("GET", "today?size=large", nil, key, nil, 200)["agenda"].(map[string]any)
	tasks := childDay["attention"].([]any)
	if len(tasks) != 1 || tasks[0].(map[string]any)["title"] != "Дело ребёнка" {
		t.Fatal(childDay)
	}
	details, ok := tasks[0].(map[string]any)["work"].(map[string]any)
	if !ok || details["description"] != "Взять список" || details["place"] != "Дома" || details["total"] != float64(2) || details["done"] != float64(1) || details["steps"].([]any)[0] != "Второй" {
		t.Fatal(details)
	}
	parentDay, err := summary(app, owner, owner, false, time.Now(), true)
	if err != nil {
		t.Fatal(err)
	}
	attention := parentDay["agenda"].(familyDay).Attention
	if len(attention) != 2 || attention[0].Note != "На проверке" || attention[0].Title != "Подтвердить" || attention[1].Note != "Просрочено" {
		t.Fatal(attention)
	}
	call("DELETE", "devices/"+d["id"].(string), outsider, "", nil, 404)
	child.Set("active", false)
	if err := app.Save(child); err != nil {
		t.Fatal(err)
	}
	call("GET", "today", nil, key, nil, 403)
	call("DELETE", "devices/"+d["id"].(string), parent, "", nil, 204)
	call("GET", "today", nil, key, nil, 401)
}
