package widgets

import (
	"testing"
	"time"
)

func TestFamilyDaySelection(t *testing.T) {
	tomorrow := time.Date(2026, 12, 5, 0, 0, 0, 0, time.UTC)
	row := func(id string, offset int, started bool) dayRow {
		day := "Сегодня"
		if offset >= 0 {
			day = "Завтра"
		}
		return dayRow{entry: entry{Href: id, at: tomorrow.Add(time.Duration(offset) * time.Hour), Day: day, Started: started}}
	}
	next := []dayRow{row("now", -5, true), row("now2", -3, true), row("important", -1, false), row("third", 3, false), row("second", 2, false), row("first", 1, false), row("fourth", 4, false)}
	a := familyDay{Date: "2026-12-04", schedule: next, Attention: []dayRow{next[2]}}
	a.finish(tomorrow)
	if len(a.Current) != 2 || len(a.Next) != 3 || a.Next[0].Href != "first" || a.More != 1 || a.MoreDate != "2026-12-05" {
		t.Fatal(a)
	}
	a = familyDay{schedule: next}
	a.finish(tomorrow)
	if len(a.Next) != 1 || a.Next[0].Day != "Сегодня" {
		t.Fatal(a)
	}
}
