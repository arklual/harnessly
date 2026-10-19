package design

// LaunchRequest is a new agent conversation in a project's folder, as the dialog starts it.
type LaunchRequest struct {
	Cwd         string
	CwdRoots    []string
	Prompt      string
	PromptFiles []string
}

// LaunchResult is the conversation started (OK) or the status and the error code or text to word for the person.
type LaunchResult struct {
	OK     bool
	TabID  string
	Status int
	Error  string
}

// TypeResult says how a message into an agent's terminal went.
type TypeResult struct {
	// Status is 0 when it was typed, otherwise the answer's status with Error.
	Status int
	Error  string
}

// PushRequest is a board sent to the person's other devices.
type PushRequest struct {
	Title, URL, Tag, DeviceID string
}

// PushResult: Sent devices accepted it; NoPhone when there was nothing to send to; Failed when the push services refused.
type PushResult struct {
	Sent    int
	NoPhone bool
	Failed  bool
}
