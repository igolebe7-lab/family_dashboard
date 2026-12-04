package widgets

import (
	"familytime/backend/internal/birthdays"
	"fmt"
	"slices"
	"sort"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

type entry struct {
	Title    string `json:"title"`
	Name     string `json:"name"`
	Color    string `json:"color"`
	Clock    string `json:"clock"`
	EndClock string `json:"endClock,omitempty"`
	Day      string `json:"day"`
	Started  bool   `json:"started"`
	Href     string `json:"href"`
	at       time.Time
}

func visible(v, i *core.Record, members map[string]*core.Record) bool {
	if v.GetString("family") != i.GetString("family") || i.GetBool("archived") || !v.GetBool("active") {
		return false
	}
	adult := slices.Contains([]string{"owner", "parent", "adult"}, v.GetString("role"))
	switch i.GetString("visibility") {
	case "family":
		return true
	case "adults":
		return adult
	case "private", "assignees":
		if i.GetString("owner") == v.Id || i.GetString("created_by") == v.Id {
			return true
		}
		if i.GetString("visibility") == "assignees" {
			for _, id := range append(i.GetStringSlice("assignees"), i.GetStringSlice("participants")...) {
				if id == v.Id {
					return true
				}
				m := members[id]
				if m != nil && slices.Contains([]string{"owner", "parent"}, v.GetString("role")) && slices.Contains([]string{"child", "teen"}, m.GetString("role")) && slices.Contains(m.GetStringSlice("managed_by"), v.Id) {
					return true
				}
			}
		}
	}
	return false
}
func summary(app core.App, actor, viewer *core.Record, personal bool, now time.Time, large bool) (map[string]any, error) {
	family := viewer.GetString("family")
	user := viewer.GetString("user")
	if user == "" {
		user = actor.GetString("user")
	}
	profile, err := app.FindRecordById("users", user)
	if err != nil {
		return nil, err
	}
	zone := profile.GetString("timezone")
	loc, err := time.LoadLocation(zone)
	if zone == "" || err != nil {
		zone = "Europe/Moscow"
		loc, _ = time.LoadLocation(zone)
	}
	local := now.In(loc)
	start := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	tomorrow := start.AddDate(0, 0, 1)
	end := start.AddDate(0, 0, 2)
	ms, err := app.FindRecordsByFilter("family_members", "family={:f} && active=true", "", 0, 0, dbx.Params{"f": family})
	if err != nil {
		return nil, err
	}
	members := map[string]*core.Record{}
	for _, m := range ms {
		members[m.Id] = m
	}
	canon := func(t time.Time) string { d, _ := types.ParseDateTime(t); return d.String() }
	p := dbx.Params{"f": family, "s": canon(start), "e": canon(end)}
	// Date ranges use the scheduled occurrence, never the series anchor. Page expansions avoid per-item queries.
	filter := "family={:f} && status!='cancelled' && status!='approved' && status!='skipped' && ((start_at >= {:s} && start_at < {:e}) || (due_at >= {:s} && due_at < {:e}) || (start_at != '' && start_at < {:s} && end_at > {:s}) || (start_at='' && due_at='' && status!='done'))"
	day := familyDay{Child: slices.Contains([]string{"child", "teen"}, viewer.GetString("role")), Date: start.Format(time.DateOnly)}
	if large {
		p["week"] = canon(now.AddDate(0, 0, 7))
		filter = "(" + filter + ") || (family={:f} && (kind='task' || kind='assignment' || kind='routine') && item.archived=false && (status='done' && kind='assignment' && item.approval_required=true || status!='done' && status!='approved' && status!='cancelled' && status!='skipped' && ((due_at!='' && due_at<={:week}) || (due_at='' && start_at!='' && start_at<={:week}))))"
	}
	rows := []entry{}
	untimed, review, allDay := 0, 0, 0
	for offset := 0; ; offset += 100 {
		batch, err := app.FindRecordsByFilter("item_occurrences", filter, "id", 100, offset, p)
		if err != nil {
			return nil, err
		}
		if len(batch) > 0 {
			for _, err := range app.ExpandRecords(batch, []string{"item"}, nil) {
				return nil, err
			}
		}
		for _, o := range batch {
			i := o.ExpandedOne("item")
			if i == nil || !visible(actor, i, members) || !visible(viewer, i, members) {
				continue
			}
			ids := append(i.GetStringSlice("assignees"), i.GetStringSlice("participants")...)
			if id := i.GetString("owner"); id != "" {
				ids = append(ids, id)
			}
			if len(ids) == 0 {
				ids = append(ids, i.GetString("created_by"))
			}
			if personal && !slices.Contains(ids, viewer.Id) {
				continue
			}
			needsReview := false
			if o.GetString("status") == "done" {
				if i.GetString("kind") == "assignment" && i.GetBool("approval_required") && slices.Contains([]string{"owner", "parent", "adult"}, viewer.GetString("role")) {
					ok := i.GetString("created_by") == viewer.Id
					for _, id := range i.GetStringSlice("assignees") {
						if m := members[id]; m != nil && m.Id != viewer.Id && permitted(viewer, m, viewer.GetString("user"), family) {
							ok = true
						}
					}
					if ok {
						review++
						needsReview = true
					}
				}
			}
			if large {
				memberID := ids[0]
				if personal {
					memberID = viewer.Id
				}
				day.collect(o, i, members[memberID], slices.Contains(ids, viewer.Id), needsReview, start, now)
				continue
			}
			if o.GetString("status") == "done" {
				continue
			}
			at := o.GetDateTime("start_at").Time()
			if at.IsZero() {
				at = o.GetDateTime("due_at").Time()
			}
			finish := o.GetDateTime("end_at").Time()
			if at.IsZero() {
				if i.GetString("kind") != "event" {
					untimed++
				}
				continue
			}
			if o.GetBool("all_day") {
				if at.Before(tomorrow) && (at.Compare(start) >= 0 || finish.After(start)) {
					if i.GetString("kind") == "event" {
						allDay++
					} else {
						untimed++
					}
				}
				continue
			}
			if at.Before(now) && !finish.After(now) {
				continue
			}
			if !at.Before(end) {
				continue
			}
			day := "Сегодня"
			if !at.Before(tomorrow) {
				day = "Завтра"
			}
			r := entry{Title: i.GetString("title"), Clock: at.In(loc).Format("15:04"), Day: day, Started: !at.After(now), Href: "/app/items/" + i.Id + "?occurrence=" + o.Id, at: at}
			if finish.After(at) {
				r.EndClock = finish.In(loc).Format("15:04")
			}
			if personal {
				ids = []string{viewer.Id}
			}
			for _, id := range ids {
				if m := members[id]; m != nil {
					r.Name = m.GetString("display_name")
					r.Color = m.GetString("color_key")
					break
				}
			}
			rows = append(rows, r)
		}
		if len(batch) < 100 {
			break
		}
	}
	sort.SliceStable(rows, func(a, b int) bool { return rows[a].at.Before(rows[b].at) })
	if len(rows) > 0 && rows[0].Day == "Сегодня" {
		rows = slices.DeleteFunc(rows, func(r entry) bool { return r.Day == "Завтра" })
	}
	if len(rows) > 3 {
		rows = rows[:3]
	}
	birth := ""
	for offset := 0; offset <= 3 && birth == ""; offset++ {
		d := start.AddDate(0, 0, offset)
		annotations, err := app.FindRecordsByFilter("day_annotations", "family={:f} && kind='birthday' && month={:m} && day={:d}", "id", 0, 0, dbx.Params{"f": family, "m": int(d.Month()), "d": d.Day()})
		if err != nil {
			return nil, err
		}
		for _, a := range annotations {
			if personal && a.GetString("linked_member") != viewer.Id {
				continue
			}
			date := d.Format("2006-01-02")
			if birthdays.VisibleOn(app, a, viewer, date) && birthdays.VisibleOn(app, a, actor, date) {
				prefix := []string{"Сегодня", "Завтра", "Через 2 дня", "Через 3 дня"}[offset]
				birth = fmt.Sprintf("%s · %s", prefix, a.GetString("title"))
				day.BirthdayDate = date
				break
			}
		}
	}
	label := "Семья"
	if personal {
		label = viewer.GetString("display_name")
	}
	result := map[string]any{"rows": rows, "label": label, "zone": zone, "clock": local.Format("15:04"), "validUntil": tomorrow, "updated": now, "untimed": untimed, "review": review, "allDay": allDay, "birthday": birth}
	if large {
		day.finish(tomorrow)
		for _, group := range [][]dayRow{day.Current, day.Next, day.Attention} {
			for j := range group {
				group[j].addWork(loc, members)
			}
		}
		result["agenda"] = day
	}
	return result, nil
}
