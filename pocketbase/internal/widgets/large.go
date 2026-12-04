package widgets

import (
	"cmp"
	"slices"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/core"
)

type dayRow struct {
	entry
	Tint            string       `json:"tint,omitempty"`
	Note            string       `json:"note,omitempty"`
	Work            *workDetails `json:"work,omitempty"`
	occurrence      *core.Record
	group, priority int
}
type workDetails struct {
	Status      string   `json:"status"`
	Priority    string   `json:"priority,omitempty"`
	Description string   `json:"description,omitempty"`
	Place       string   `json:"place,omitempty"`
	Due         string   `json:"due,omitempty"`
	Reason      string   `json:"reason,omitempty"`
	Total       int      `json:"total,omitempty"`
	Done        int      `json:"done,omitempty"`
	Steps       []string `json:"steps,omitempty"`
	Approval    bool     `json:"approval,omitempty"`
	Points      int      `json:"points,omitempty"`
	Reminder    *int     `json:"reminder,omitempty"`
	Assignees   []string `json:"assignees,omitempty"`
}

func excerpt(s string, limit int) string {
	r := []rune(strings.Join(strings.Fields(s), " "))
	if len(r) > limit {
		return string(r[:limit-1]) + "…"
	}
	return string(r)
}

// Read details only for the selected visible rows, from the existing batch expansion.
func (r *dayRow) addWork(loc *time.Location, members map[string]*core.Record) {
	o := r.occurrence
	if o == nil {
		return
	}
	i := o.ExpandedOne("item")
	w := &workDetails{Status: o.GetString("status"), Priority: i.GetString("priority"), Description: excerpt(i.GetString("description"), 160), Place: excerpt(i.GetString("location_text"), 60), Approval: i.GetBool("approval_required")}
	if i.GetBool("reminder_enabled") {
		minutes := i.GetInt("reminder_offset_minutes")
		w.Reminder = &minutes
	}
	if w.Status == "rejected" {
		w.Reason = excerpt(o.GetString("rejection_reason"), 100)
	}
	for _, id := range i.GetStringSlice("assignees") {
		if m := members[id]; m != nil {
			w.Assignees = append(w.Assignees, excerpt(m.GetString("display_name"), 32))
			if w.Approval && slices.Contains([]string{"child", "teen"}, m.GetString("role")) {
				w.Points = i.GetInt("points")
			}
		}
	}
	if due := o.GetDateTime("due_at").Time(); !due.IsZero() {
		format := "02.01 · 15:04"
		if o.GetBool("all_day") {
			format = "02.01"
		}
		w.Due = due.In(loc).Format(format)
	}
	var steps []struct{ ID, Title string }
	if i.UnmarshalJSONField("checklist_json", &steps) == nil {
		checked := o.GetStringSlice("checklist_done_json")
		for _, s := range steps {
			if s.ID == "" || strings.TrimSpace(s.Title) == "" {
				continue
			}
			w.Total++
			if slices.Contains(checked, s.ID) {
				w.Done++
			} else if len(w.Steps) < 2 {
				w.Steps = append(w.Steps, excerpt(s.Title, 64))
			}
		}
	}
	r.Work = w
}

type familyDay struct {
	Date         string   `json:"date"`
	Child        bool     `json:"child"`
	Current      []dayRow `json:"current"`
	Next         []dayRow `json:"next"`
	Attention    []dayRow `json:"attention"`
	More         int      `json:"more"`
	MoreDate     string   `json:"moreDate,omitempty"`
	BirthdayDate string   `json:"birthdayDate,omitempty"`
	schedule     []dayRow
}

func (d *familyDay) collect(o, i, m *core.Record, own, review bool, start, now time.Time) {
	at := o.GetDateTime("start_at").Time()
	due := o.GetDateTime("due_at").Time()
	if at.IsZero() {
		at = due
	}
	if due.IsZero() {
		due = at
	}
	end := o.GetDateTime("end_at").Time()
	loc := start.Location()
	tomorrow := start.AddDate(0, 0, 1)
	r := dayRow{entry: entry{Title: i.GetString("title"), Href: "/app/items/" + i.Id + "?occurrence=" + o.Id, at: at, Day: "Сегодня"}}
	if i.GetString("kind") != "event" {
		r.occurrence = o
	}
	if m != nil {
		r.Name = m.GetString("display_name")
		r.Color = m.GetString("color_key")
		r.Tint = m.GetString("color_hex")
	}
	if !at.IsZero() {
		r.Clock = at.In(loc).Format("15:04")
	}
	if !at.Before(tomorrow) {
		r.Day = "Завтра"
	}
	if end.After(at) && !at.IsZero() {
		r.EndClock = end.In(loc).Format("15:04")
	}
	allDay := o.GetBool("all_day")
	if allDay {
		r.Clock = "Весь день"
		r.EndClock = ""
	}
	done := o.GetString("status") == "done"
	if !done && !at.IsZero() && at.Before(tomorrow.AddDate(0, 0, 1)) {
		r.Started = !at.After(now) && (end.After(now) || allDay && !at.Before(start))
		if r.Started || !at.Before(now) {
			d.schedule = append(d.schedule, r)
		}
	}
	if i.GetString("kind") == "event" || done && !review || d.Child && (!own || done) {
		return
	}
	important := i.GetString("priority") == "urgent" || i.GetString("priority") == "high"
	switch {
	case review:
		r.group = 0
		r.Note = "На проверке"
	case !due.IsZero() && due.Before(now) && (!allDay || due.Before(start)):
		r.group = 1
		r.Note = "Просрочено"
	case important && !due.IsZero() && !due.After(now.AddDate(0, 0, 7)):
		r.group = 2
		r.Note = "Важно"
		if !allDay && due.Before(tomorrow) {
			r.Note = "До " + due.In(loc).Format("15:04")
		} else if !due.Before(tomorrow) {
			r.Note += " · " + due.In(loc).Format("02.01")
		}
	case d.Child && (due.IsZero() || due.Before(tomorrow.AddDate(0, 0, 1))):
		r.group = 3
		r.Note = "Без срока"
		if !due.IsZero() {
			r.Note = due.In(loc).Format("02.01")
			if !allDay {
				r.Note += " · " + due.In(loc).Format("15:04")
			}
		}
	default:
		return
	}
	r.priority = map[string]int{"urgent": 0, "high": 1, "normal": 2, "low": 3}[i.GetString("priority")]
	r.at = due
	d.Attention = append(d.Attention, r)
	// Candidates arrive in pages; keep only the best two, not the family's history.
	slices.SortFunc(d.Attention, func(a, b dayRow) int {
		if n := cmp.Compare(a.group, b.group); n != 0 {
			return n
		}
		if n := cmp.Compare(a.priority, b.priority); n != 0 {
			return n
		}
		if a.at.IsZero() != b.at.IsZero() {
			if a.at.IsZero() {
				return 1
			}
			return -1
		}
		if n := a.at.Compare(b.at); n != 0 {
			return n
		}
		return cmp.Compare(a.Href, b.Href)
	})
	if len(d.Attention) > 2 {
		d.Attention = d.Attention[:2]
	}
}
func (d *familyDay) finish(tomorrow time.Time) {
	d.Current = []dayRow{}
	d.Next = []dayRow{}
	if d.Attention == nil {
		d.Attention = []dayRow{}
	}
	slices.SortStableFunc(d.schedule, func(a, b dayRow) int { return a.at.Compare(b.at) })
	upcoming := []dayRow{}
	for _, r := range d.schedule {
		if slices.ContainsFunc(d.Attention, func(a dayRow) bool { return a.Href == r.Href }) {
			continue
		}
		if r.Started {
			d.Current = append(d.Current, r)
		} else {
			upcoming = append(upcoming, r)
		}
	}
	if len(upcoming) > 0 && upcoming[0].Day == "Сегодня" {
		upcoming = slices.DeleteFunc(upcoming, func(r dayRow) bool { return r.Day == "Завтра" })
	}
	d.Next = upcoming
	if len(d.Next) > 3 {
		d.More = len(d.Next) - 3
		d.Next = d.Next[:3]
		d.MoreDate = d.Date
		if d.Next[0].Day == "Завтра" {
			d.MoreDate = tomorrow.Format(time.DateOnly)
		}
	}
	if len(d.Current) > 2 {
		// The footer opens one day, so only count hidden entries belonging to that day.
		if d.MoreDate != d.Date {
			d.More = 0
		}
		d.More += len(d.Current) - 2
		d.MoreDate = d.Date
		d.Current = d.Current[:2]
	}
}
