// Appended to a temporary copy of src/main.rs by production.py.
#[derive(serde::Deserialize)]
struct MatrixCase {
    task: Task,
    request: Op,
    approved: bool,
    closed: bool,
    incident: bool,
    spent: u64,
    held: u64,
    limit: Option<u64>,
}

fn main() -> Result<()> {
    let cases: Vec<MatrixCase> = serde_json::from_slice(&std::fs::read("batch.json")?)?;
    for c in cases {
        let mut state = c.task.replay()?;
        state.limit = c.limit;
        state.spent = c.spent;
        state.held = c.held;
        if c.incident {
            state.incidents.insert(1, 1);
        }
        if c.closed {
            state.outcome = Some(Outcome {
                status: Status::Shipped,
                revenue_cents: 0,
                minutes: 1,
                stars: 0,
                feedback: "Complete".into(),
            });
        }
        let Op::Request(request) = c.request else {
            bail!("expected a request")
        };
        let answer = review::assess(&c.task, &state, &request, c.approved).ok();
        println!("{}", serde_json::to_string(&answer)?);
    }
    Ok(())
}
