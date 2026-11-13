package envsetup

import (
	"strings"

	"github.com/ly-solutions/harnessly/internal/hubproto"
)

// provider puts the item's model provider into the machine's registry as the environment's: the person sees it beside
// their own accounts and cannot change or remove it. The source names the key and the secret variables; a secret of
// the person's safe that is not there is asked for, a reference to the organization's secret is read once to say now,
// not at the first launch, that it cannot be read.
func (ex *execution) provider(i int) {
	it := ex.items[i]
	if ex.r.Providers == nil {
		ex.fail(i, "эта машина не держит провайдеров моделей из окружения")
		return
	}
	if ex.sandbox {
		ex.done(i, hubproto.EnvSkipped, "в песочнице провайдеры не подключаются")
		return
	}
	if !ex.modifies {
		if ex.r.Providers.Has(it.ItemID) {
			ex.done(i, hubproto.EnvSkipped, "уже подключён")
		} else {
			ex.pend(i, "не подключён — подключится при обновлении")
		}
		return
	}
	changed, refs, err := ex.r.Providers.Apply(it.ItemID, it.Name, it.Source)
	if err != nil {
		ex.fail(i, "провайдер не подключён: "+err.Error())
		return
	}
	var missing, unread []string
	for _, ref := range refs {
		switch {
		case ex.r.Secrets == nil:
			unread = append(unread, ref)
		case strings.HasPrefix(ref, "vault:"):
			if _, err := ex.r.Secrets.Reveal([]string{ref}); err != nil {
				unread = append(unread, ref)
			}
		case !ex.r.Secrets.Has(ref):
			ex.needSecret(ref, "Окружение команды: провайдер «"+it.Name+"»")
			missing = append(missing, ref)
		}
	}
	switch {
	case len(unread) > 0:
		ex.fail(i, "подключён, но секрет организации не читается: "+strings.Join(unread, ", "))
	case len(missing) > 0:
		ex.pend(i, "подключён, ждёт секрет в сейфе: "+strings.Join(missing, ", "))
	case changed:
		ex.done(i, hubproto.EnvOK, "подключён")
	default:
		ex.done(i, hubproto.EnvSkipped, "уже подключён")
	}
}

// providerItems are the provider items of the list.
func (ex *execution) providerItems() []string {
	keep := []string{}
	for _, it := range ex.items {
		if it.Kind == hubproto.EnvKindProvider {
			keep = append(keep, it.ItemID)
		}
	}
	return keep
}

// pruneProviders takes off the environment's providers whose items left the list, after a full run on the machine.
func (ex *execution) pruneProviders() {
	if ex.r.Providers == nil {
		return
	}
	gone, err := ex.r.Providers.Prune(ex.providerItems())
	if err != nil {
		ex.r.logf("warn", "envsetup: the environment's providers not pruned", "error", err.Error())
		return
	}
	for _, id := range gone {
		ex.r.logf("info", "envsetup: the environment's provider taken off", "item", id)
	}
}
