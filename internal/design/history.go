package design

type historyState struct{}

func (l *Library) startHistory(runtime string, onFailure func(string)) {}

func (l *Library) stopHistory() {}
