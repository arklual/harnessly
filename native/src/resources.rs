//! What the app itself takes from the computer (`getSystemResources` of the bridge): the CPU share and the memory of the
//! shell's process and every process it started (WebKitGTK's web processes, a local runtime). On macOS and Windows the
//! system's web view runs in processes the OS owns, so they are not counted there.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Memory {
    /// Bytes in RAM.
    pub used: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Resources {
    /// Percent of one core since the previous call (the first call after start reports 0), as Electron's
    /// `percentCPUUsage` does.
    pub cpu: f32,
    pub memory: Memory,
}

/// One process as the tree sum needs it.
#[derive(Debug, Clone, Copy)]
pub struct Proc {
    pub pid: u32,
    pub parent: Option<u32>,
    pub cpu: f32,
    pub memory: u64,
}

/// Sums `root` and all its descendants.
pub fn tree_usage(procs: &[Proc], root: u32) -> Resources {
    let mut children: HashMap<u32, Vec<&Proc>> = HashMap::new();
    let mut by_pid: HashMap<u32, &Proc> = HashMap::new();
    for p in procs {
        by_pid.insert(p.pid, p);
        if let Some(parent) = p.parent.filter(|&parent| parent != p.pid) {
            children.entry(parent).or_default().push(p);
        }
    }
    let (mut cpu, mut used) = (0.0f32, 0u64);
    let mut stack: Vec<&Proc> = by_pid.get(&root).copied().into_iter().collect();
    let mut seen = std::collections::HashSet::new();
    while let Some(p) = stack.pop() {
        if !seen.insert(p.pid) {
            continue;
        }
        cpu += p.cpu;
        used += p.memory;
        if let Some(kids) = children.get(&p.pid) {
            stack.extend(kids.iter().copied());
        }
    }
    Resources { cpu, memory: Memory { used } }
}

/// Keeps the process table between calls: the CPU share is measured from one refresh to the next.
#[derive(Default)]
pub struct Meter(Mutex<Option<System>>);

impl Meter {
    pub fn read(&self) -> Resources {
        let mut slot = self.0.lock().unwrap();
        if slot.is_none() {
            // The process table can be unreadable (a sandbox): then the app reports nothing used rather than fail.
            *slot = System::new().ok();
        }
        let Some(sys) = slot.as_mut() else { return Resources { cpu: 0.0, memory: Memory { used: 0 } } };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cpu().with_memory());
        let procs: Vec<Proc> = sys
            .processes()
            .iter()
            .map(|(pid, p)| Proc {
                pid: pid.as_u32(),
                parent: p.parent().map(Pid::as_u32),
                cpu: p.cpu_usage(),
                memory: p.memory(),
            })
            .collect();
        tree_usage(&procs, std::process::id())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(pid: u32, parent: Option<u32>, cpu: f32, memory: u64) -> Proc {
        Proc { pid, parent, cpu, memory }
    }

    #[test]
    fn sums_the_app_and_its_descendants_only() {
        let procs = [
            p(1, None, 50.0, 1000),
            p(10, Some(1), 2.0, 100),
            p(11, Some(10), 3.0, 200),
            p(12, Some(11), 1.5, 50),
            p(20, Some(1), 40.0, 9000),
        ];
        let r = tree_usage(&procs, 10);
        assert_eq!(r.cpu, 6.5);
        assert_eq!(r.memory.used, 350);
    }

    #[test]
    fn unknown_root_and_self_parent_are_safe() {
        assert_eq!(tree_usage(&[], 7), Resources { cpu: 0.0, memory: Memory { used: 0 } });
        let r = tree_usage(&[p(7, Some(7), 1.0, 10)], 7);
        assert_eq!(r.memory.used, 10);
    }

    #[test]
    fn serializes_as_electron_did() {
        let json = serde_json::to_value(Resources { cpu: 1.5, memory: Memory { used: 42 } }).unwrap();
        assert_eq!(json, serde_json::json!({ "cpu": 1.5, "memory": { "used": 42 } }));
    }

    #[test]
    fn meter_counts_this_test_process() {
        let r = Meter::default().read();
        assert!(r.memory.used > 0);
    }
}
