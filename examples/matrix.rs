use center::{Gate, Permission::*, Verdict::*};

fn main() {
    let mut out = String::new();
    let flags = [false, true];
    let cents = [0, 1, 100, u64::MAX];
    for permission in [Read, Write, Delete, Send, Spend, Publish] {
        for permitted in flags {
            for spend_permitted in flags {
                for gated in flags {
                    for approved in flags {
                        for ceiling in cents {
                            for available in cents {
                                let g = Gate {
                                    permission,
                                    permitted,
                                    spend_permitted,
                                    gated,
                                    approved,
                                    ceiling,
                                    available,
                                };
                                for incident in flags {
                                    for max_cost in [1, u64::MAX] {
                                        let result =
                                            if (incident && ceiling > 0) || ceiling > max_cost {
                                                Forbidden
                                            } else {
                                                g.decide()
                                            };
                                        out.push(match result {
                                            Forbidden => 'F',
                                            OverBudget => 'B',
                                            Pending => 'P',
                                            Allowed => 'A',
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    print!("{out}");
}
