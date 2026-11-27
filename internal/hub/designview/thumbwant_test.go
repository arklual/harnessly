package designview

import (
	"context"
	"testing"
	"time"

	"github.com/ly-solutions/harnessly/internal/filestore"
)

// headAt is a room whose project changed last at a given moment.
type headAt struct {
	*memRoom
	at int64
}

func (r headAt) HistoryUnder(context.Context, string, int) ([]filestore.Entry, error) {
	return []filestore.Entry{{Rev: 9, At: r.at}}, nil
}

// HRN-1798: a board's picture is drawn again when it is missing or older than the project's last change.
func TestThumbWantFollowsTheProject(t *testing.T) {
	ctx := context.Background()
	at := time.Now().Add(-time.Hour).UnixMilli()
	room := headAt{newMemRoom(), at}
	v := New(Options{
		Rooms:  func(context.Context, string) (Room, error) { return room, nil },
		Thumbs: pictureRoom(t, filestore.KindThumbs, map[string]string{filestore.ThumbPath("shop", "Home.dc.html"): "thumb-home"}),
		Dir:    t.TempDir(),
	})
	rev, _, _, want, err := v.ThumbWant(ctx, "s1", "shop", "Home.dc.html")
	if err != nil || want || rev != 9 {
		t.Fatalf("a fresh picture: rev %d want %v %v", rev, want, err)
	}
	if _, _, _, want, _ := v.ThumbWant(ctx, "s1", "shop", "About.dc.html"); !want {
		t.Fatal("a board with no picture is not drawn")
	}
	room.at = time.Now().Add(time.Hour).UnixMilli()
	v.o.Rooms = func(context.Context, string) (Room, error) { return room, nil }
	if _, _, _, want, _ := v.ThumbWant(ctx, "s1", "shop", "Home.dc.html"); !want {
		t.Fatal("a picture older than the project's last change is not drawn again")
	}
	if _, _, _, want, _ := v.ThumbWant(ctx, "../x", "shop", "Home.dc.html"); want {
		t.Fatal("a bad space")
	}
}
