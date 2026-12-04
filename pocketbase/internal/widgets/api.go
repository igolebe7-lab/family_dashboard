package widgets

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base32"
	"encoding/hex"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/router"
)

const collection = "widget_devices"
const base = "/api/familytime/widgets"

func Register(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		g := e.Router.Group(base)
		g.BindFunc(func(e *core.RequestEvent) error {
			e.Response.Header().Set("Cache-Control", "private, no-store")
			return e.Next()
		})
		g.POST("/devices", create).Bind(apis.RequireAuth("users"), apis.BodyLimit(1024))
		g.GET("/devices", list).Bind(apis.RequireAuth("users"))
		g.DELETE("/devices/{id}", revoke).Bind(apis.RequireAuth("users"))
		g.POST("/exchange", exchange).Bind(apis.BodyLimit(1024))
		g.GET("/today", today)
		return e.Next()
	})
}

func secret(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b)
}
func digest(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func permitted(actor, target *core.Record, user, family string) bool {
	if actor.GetString("user") != user || actor.GetString("family") != family || target.GetString("family") != family || !actor.GetBool("active") || !target.GetBool("active") {
		return false
	}
	return actor.Id == target.Id || (slices.Contains([]string{"child", "teen"}, target.GetString("role")) && (actor.GetString("role") == "owner" || actor.GetString("role") == "parent" && slices.Contains(target.GetStringSlice("managed_by"), actor.Id)))
}
func profiles(app core.App, d *core.Record) (*core.Record, *core.Record, error) {
	actor, err := app.FindRecordById("family_members", d.GetString("actor"))
	if err != nil {
		return nil, nil, err
	}
	member, err := app.FindRecordById("family_members", d.GetString("member"))
	if err != nil {
		return nil, nil, err
	}
	if !permitted(actor, member, d.GetString("user"), d.GetString("family")) {
		return nil, nil, apis.NewApiError(403, "Доступ к профилю отозван", nil)
	}
	return actor, member, nil
}
func create(e *core.RequestEvent) error {
	var b struct {
		Family, Member string
		Personal       bool
	}
	if err := e.BindBody(&b); err != nil {
		return e.BadRequestError("Проверьте профиль", nil)
	}
	code := secret(12)
	var id string
	err := e.App.RunInTransaction(func(tx core.App) error {
		member, err := tx.FindRecordById("family_members", b.Member)
		if err != nil {
			return e.ForbiddenError("Профиль недоступен", nil)
		}
		actors, err := tx.FindRecordsByFilter("family_members", "user={:u} && family={:f} && active=true", "id", 0, 0, dbx.Params{"u": e.Auth.Id, "f": b.Family})
		if err != nil {
			return err
		}
		var actor string
		for _, a := range actors {
			if permitted(a, member, e.Auth.Id, b.Family) {
				actor = a.Id
				break
			}
		}
		if actor == "" {
			return e.ForbiddenError("Профиль недоступен", nil)
		}
		rows, err := tx.FindRecordsByFilter(collection, "user={:u}", "", 0, 0, dbx.Params{"u": e.Auth.Id})
		if err != nil {
			return err
		}
		live := 0
		for _, r := range rows {
			if r.GetDateTime("expires").Time().After(time.Now()) {
				live++
			} else if err := tx.Delete(r); err != nil {
				return err
			}
		}
		if live >= 20 {
			return e.BadRequestError("Отключите неиспользуемый виджет", nil)
		}
		c, err := tx.FindCollectionByNameOrId(collection)
		if err != nil {
			return err
		}
		r := core.NewRecord(c)
		for k, v := range map[string]any{"family": b.Family, "member": member.Id, "user": e.Auth.Id, "actor": actor, "personal": b.Personal || member.Id != actor, "digest": digest(code), "expires": time.Now().Add(10 * time.Minute)} {
			r.Set(k, v)
		}
		if err := tx.Save(r); err != nil {
			return err
		}
		id = r.Id
		return nil
	})
	if err != nil {
		return err
	}
	return e.JSON(200, map[string]string{"id": id, "code": code})
}
func list(e *core.RequestEvent) error {
	rows, err := e.App.FindRecordsByFilter(collection, "user={:u} && family={:f} && expires>@now", "-created", 20, 0, dbx.Params{"u": e.Auth.Id, "f": e.Request.URL.Query().Get("family")})
	if err != nil {
		return err
	}
	out := []map[string]any{}
	for _, r := range rows {
		out = append(out, map[string]any{"id": r.Id, "member": r.GetString("member"), "personal": r.GetBool("personal"), "paired": r.GetBool("paired"), "created": r.GetString("created")})
	}
	return e.JSON(200, map[string]any{"devices": out})
}
func revoke(e *core.RequestEvent) error {
	r, err := e.App.FindRecordById(collection, e.Request.PathValue("id"))
	if err != nil || r.GetString("user") != e.Auth.Id {
		return e.NotFoundError("Подключение не найдено", nil)
	}
	if err := e.App.Delete(r); err != nil {
		return err
	}
	return e.NoContent(204)
}
func lookup(app core.App, s string, paired bool) (*core.Record, error) {
	if len(s) < 16 || len(s) > 64 {
		return nil, apis.NewApiError(401, "Подключите виджет заново", nil)
	}
	r, err := app.FindFirstRecordByFilter(collection, "digest={:h} && paired={:paired}", dbx.Params{"h": digest(s), "paired": paired})
	if errors.Is(err, sql.ErrNoRows) || err == nil && !r.GetDateTime("expires").Time().After(time.Now()) {
		return nil, apis.NewApiError(401, "Подключите виджет заново", nil)
	}
	return r, err
}

var proofFormat = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

func exchange(e *core.RequestEvent) error {
	var b struct{ Code, Proof string }
	if err := e.BindBody(&b); err != nil {
		return e.BadRequestError("Проверьте код", nil)
	}
	code := strings.ToUpper(strings.TrimSpace(b.Code))
	key := secret(32)
	if b.Proof != "" {
		b.Proof = strings.ToLower(b.Proof)
		if !proofFormat.MatchString(b.Proof) {
			return e.BadRequestError("Обновите скрипт FamilyTime", nil)
		}
		key = digest("familytime:widget:pair:v2:" + code + ":" + b.Proof)
	}
	err := e.App.RunInTransaction(func(tx core.App) error {
		r, err := lookup(tx, code, false)
		if err != nil {
			// A response can be lost after commit. Never reissue from a spent code
			// alone, or recreate a revoked device; check membership on replay.
			var denial *router.ApiError
			if b.Proof != "" && errors.As(err, &denial) && denial.Status == 401 {
				paired, retryErr := lookup(tx, key, true)
				if retryErr != nil {
					return retryErr
				}
				if time.Since(paired.GetDateTime("created").Time()) <= 10*time.Minute {
					_, _, retryErr = profiles(tx, paired)
					return retryErr
				}
			}
			return err
		}
		if _, _, err := profiles(tx, r); err != nil {
			return err
		}
		r.Set("digest", digest(key))
		r.Set("paired", true)
		r.Set("expires", time.Now().AddDate(1, 0, 0))
		return tx.Save(r)
	})
	if err != nil {
		return err
	}
	return e.JSON(200, map[string]string{"key": key})
}
func today(e *core.RequestEvent) error {
	d, err := lookup(e.App, e.Request.Header.Get("X-Widget-Key"), true)
	if err != nil {
		return err
	}
	actor, target, err := profiles(e.App, d)
	if err != nil {
		return err
	}
	data, err := summary(e.App, actor, target, d.GetBool("personal"), time.Now(), e.Request.URL.Query().Get("size") == "large")
	if err != nil {
		return err
	}
	return e.JSON(200, data)
}
