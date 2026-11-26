package hubproto

// CodeRelinkRequired is the code of a refusal of a machine's request in its owner's name: the owner did not accept the
// machine's keys (the machine was given to them, or registered with somebody else's code). Registering the machine again
// with a code of the owner's lifts it.
const CodeRelinkRequired = "machine_relink_required"
