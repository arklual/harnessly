package kitadd

import "testing"

func TestFoldRootsAndAdoptItems(t *testing.T) {
	comps := []genComp{{ID: "Modal"}, {ID: "ModalRoot"}, {ID: "ModalBody", Part: "ModalRoot"}, {ID: "ListBox"}, {ID: "ListBoxItem"}, {ID: "ListBoxItemIndicator", Part: "ListBoxItem"}, {ID: "Collection"}}
	out := adoptItems("@heroui/react", foldRoots(comps))
	got := map[string]string{}
	for _, c := range out {
		got[c.ID] = c.Part
	}
	if _, ok := got["ModalRoot"]; ok || got["ModalBody"] != "Modal" {
		t.Errorf("root not folded: %v", got)
	}
	if got["ListBoxItem"] != "ListBox" || got["ListBoxItemIndicator"] != "ListBox" {
		t.Errorf("items not adopted: %v", got)
	}
	if _, ok := got["Collection"]; ok {
		t.Errorf("headless kept: %v", got)
	}
}

func TestRecipeSampleNeedsItsNames(t *testing.T) {
	has := func(n string) bool { return n == "Button" }
	props := []kitProp{{Name: "in"}}
	if recipeSample("@mui/material", "Fade", has, props) != nil {
		t.Error("recipe applied though Box is missing")
	}
	if recipeSample("@mui/material", "ButtonGroup", has, nil) == nil {
		t.Error("recipe not applied")
	}
}
