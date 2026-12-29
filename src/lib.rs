//! The decision shared by the CLI and the cross-language comparison.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[serde(try_from = "String")]
pub enum Permission {
    Read,
    Write,
    Delete,
    Send,
    Spend,
    Publish,
}

// Accept only the documented JSON strings, including inside grant lists.
impl TryFrom<String> for Permission {
    type Error = &'static str;
    fn try_from(s: String) -> std::result::Result<Self, Self::Error> {
        match s.as_str() {
            "read" => Ok(Self::Read),
            "write" => Ok(Self::Write),
            "delete" => Ok(Self::Delete),
            "send" => Ok(Self::Send),
            "spend" => Ok(Self::Spend),
            "publish" => Ok(Self::Publish),
            _ => Err("invalid Permission name"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[serde(try_from = "String")]
pub enum Verdict {
    Forbidden,
    OverBudget,
    Pending,
    Allowed,
}

// Accept only the documented JSON strings, including inside grant lists.
impl TryFrom<String> for Verdict {
    type Error = &'static str;
    fn try_from(s: String) -> std::result::Result<Self, Self::Error> {
        match s.as_str() {
            "forbidden" => Ok(Self::Forbidden),
            "over_budget" => Ok(Self::OverBudget),
            "pending" => Ok(Self::Pending),
            "allowed" => Ok(Self::Allowed),
            _ => Err("invalid Verdict name"),
        }
    }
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
