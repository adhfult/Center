//! The decision shared by the CLI and the cross-language comparison.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    Read,
    Write,
    Delete,
    Send,
    Spend,
    Publish,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Forbidden,
    OverBudget,
    Pending,
    Allowed,
}

pub struct Gate {
    pub permission: Permission,
    pub permitted: bool,
    pub spend_permitted: bool,
    pub gated: bool,
    pub approved: bool,
    pub ceiling: u64,
    pub available: u64,
}

impl Gate {
    pub fn decide(&self) -> Verdict {
        use Permission::*;
        if !self.permitted || (self.ceiling > 0 && !self.spend_permitted) {
            Verdict::Forbidden
        } else if self.ceiling > self.available {
            Verdict::OverBudget
        } else if !self.approved
            && (self.gated
                || self.ceiling > 0
                || matches!(self.permission, Delete | Send | Spend | Publish))
        {
            Verdict::Pending
        } else {
            Verdict::Allowed
        }
    }
}
