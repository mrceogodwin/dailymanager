"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, ChevronDown, CircleAlert, Pencil, Plus, Target, Trash2, TrendingUp, X } from "lucide-react";

async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Something went wrong. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function memberId(member) {
  return String(member?.user_id || member?.id || "");
}

function memberLabel(member) {
  return member?.name || member?.email || "Workspace member";
}

const inputStyle = {
  width: "100%",
  minWidth: 0,
  padding: "10px 11px",
  border: "1px solid var(--line, #343b3d)",
  borderRadius: 9,
  background: "var(--surface, #171b1d)",
  color: "var(--text, #f4f5f5)",
  font: "inherit",
  fontSize: 13,
};

const labelStyle = { display: "grid", gap: 6, color: "var(--muted, #a3abad)", fontSize: 12, fontWeight: 600 };
const buttonStyle = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7,
  borderRadius: 9, padding: "9px 12px", border: "1px solid var(--line, #343b3d)",
  background: "var(--surface, #171b1d)", color: "var(--text, #f4f5f5)",
  fontSize: 12, fontWeight: 650, cursor: "pointer",
};

const statusLabels = { draft: "Draft", active: "On track", at_risk: "At risk", completed: "Completed", archived: "Archived" };
const statusColors = { draft: "#8b9498", active: "#32a879", at_risk: "#df9943", completed: "#32a879", archived: "#8b9498" };

function GoalForm({ initial, members, currentUserId, busy, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    title: initial?.title || "",
    description: initial?.description || "",
    owner_user_id: initial?.owner_user_id || currentUserId || "",
    start_date: initial?.start_date ? String(initial.start_date).slice(0, 10) : "",
    due_date: initial?.due_date ? String(initial.due_date).slice(0, 10) : "",
    status: initial?.status || "active",
  }));
  function change(name, value) { setDraft((current) => ({ ...current, [name]: value })); }

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(draft); }} style={{ display: "grid", gap: 13, padding: 16, border: "1px solid var(--line, #343b3d)", borderRadius: 12, background: "var(--surface, #171b1d)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <b style={{ fontSize: 14 }}>{initial?.id ? "Edit goal" : "Create a goal"}</b>
        <button type="button" onClick={onCancel} aria-label="Close goal form" style={{ ...buttonStyle, padding: 6 }}><X size={15} /></button>
      </div>
      <label style={labelStyle}>Goal title
        <input required maxLength={140} value={draft.title} onChange={(event) => change("title", event.target.value)} placeholder="e.g. Improve customer retention" style={inputStyle} />
      </label>
      <label style={labelStyle}>Description
        <textarea maxLength={2000} rows={3} value={draft.description} onChange={(event) => change("description", event.target.value)} placeholder="Describe the outcome this goal should achieve." style={{ ...inputStyle, resize: "vertical" }} />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: 10 }}>
        <label style={labelStyle}>Goal owner
          <select value={draft.owner_user_id} onChange={(event) => change("owner_user_id", event.target.value)} style={inputStyle}>
            <option value="">No owner assigned</option>
            {members.map((member) => <option key={memberId(member)} value={memberId(member)}>{memberLabel(member)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Status
          <select value={draft.status} onChange={(event) => change("status", event.target.value)} style={inputStyle}>
            <option value="draft">Draft</option><option value="active">On track</option><option value="at_risk">At risk</option><option value="completed">Completed</option><option value="archived">Archived</option>
          </select>
        </label>
        <label style={labelStyle}>Start date
          <input type="date" value={draft.start_date} onChange={(event) => change("start_date", event.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>Due date
          <input type="date" value={draft.due_date} min={draft.start_date || undefined} onChange={(event) => change("due_date", event.target.value)} style={inputStyle} />
        </label>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
        <button type="button" onClick={onCancel} style={buttonStyle}>Cancel</button>
        <button type="submit" disabled={busy} className="primary-button"><Check size={14} /> {busy ? "Saving…" : "Save goal"}</button>
      </div>
    </form>
  );
}

function KeyResultForm({ members, busy, onSave, onCancel }) {
  const [draft, setDraft] = useState({
    title: "", description: "", metric_type: "number", unit: "",
    start_value: "0", current_value: "0", target_value: "10", owner_user_id: "",
  });
  function change(name, value) { setDraft((current) => ({ ...current, [name]: value })); }

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(draft); }} style={{ display: "grid", gap: 11, padding: 14, marginTop: 12, border: "1px solid var(--line, #343b3d)", borderRadius: 11, background: "var(--surface, #171b1d)" }}>
      <b style={{ fontSize: 13 }}>Add a measurable key result</b>
      <label style={labelStyle}>Key result
        <input required maxLength={140} value={draft.title} onChange={(event) => change("title", event.target.value)} placeholder="e.g. Reach 90% customer satisfaction" style={inputStyle} />
      </label>
      <label style={labelStyle}>Description (optional)
        <input maxLength={1000} value={draft.description} onChange={(event) => change("description", event.target.value)} placeholder="Add context or measurement notes" style={inputStyle} />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: 9 }}>
        <label style={labelStyle}>Measure
          <select value={draft.metric_type} onChange={(event) => change("metric_type", event.target.value)} style={inputStyle}>
            <option value="number">Number</option><option value="percentage">Percentage</option><option value="currency">Currency</option><option value="boolean">Yes / No</option>
          </select>
        </label>
        <label style={labelStyle}>Unit
          <input maxLength={16} value={draft.unit} onChange={(event) => change("unit", event.target.value)} placeholder={draft.metric_type === "currency" ? "NGN" : draft.metric_type === "percentage" ? "%" : "e.g. customers"} style={inputStyle} />
        </label>
        <label style={labelStyle}>Starting value
          <input type="number" step="any" value={draft.start_value} onChange={(event) => change("start_value", event.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>Current value
          <input type="number" step="any" value={draft.current_value} onChange={(event) => change("current_value", event.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>Target value
          <input required type="number" step="any" value={draft.target_value} onChange={(event) => change("target_value", event.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>Key result owner
          <select value={draft.owner_user_id} onChange={(event) => change("owner_user_id", event.target.value)} style={inputStyle}>
            <option value="">No owner assigned</option>
            {members.map((member) => <option key={memberId(member)} value={memberId(member)}>{memberLabel(member)}</option>)}
          </select>
        </label>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" onClick={onCancel} style={buttonStyle}>Cancel</button>
        <button type="submit" disabled={busy} className="primary-button"><Plus size={14} /> {busy ? "Saving…" : "Add key result"}</button>
      </div>
    </form>
  );
}

export default function GoalsOkrsPanel({ workspaceId, members = [], currentUserId }) {
  const [goals, setGoals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [expandedGoalId, setExpandedGoalId] = useState(null);
  const [goalEditor, setGoalEditor] = useState(null);
  const [addingKeyResultTo, setAddingKeyResultTo] = useState(null);
  const [progressDrafts, setProgressDrafts] = useState({});

  const refresh = useCallback(async ({ preserveNotice = false } = {}) => {
    if (!workspaceId) { setGoals([]); setLoading(false); return; }
    setLoading(true);
    try {
      const data = await request("/api/workspace/goals", { method: "GET" });
      setGoals(Array.isArray(data.goals) ? data.goals : []);
      if (!preserveNotice) setNotice("");
    } catch (error) {
      setNotice(error.message || "Could not load goals.");
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => { refresh(); }, [refresh]);

  const keyResults = useMemo(() => goals.flatMap((goal) => goal.key_results || []), [goals]);
  const activeGoals = goals.filter((goal) => ["active", "at_risk"].includes(goal.status));
  const atRiskGoals = goals.filter((goal) => goal.status === "at_risk");
  const averageProgress = goals.length
    ? Math.round(goals.reduce((total, goal) => total + Number(goal.progress || 0), 0) / goals.length)
    : 0;

  async function saveGoal(draft) {
    setBusy(true);
    try {
      const kind = goalEditor?.id ? "goal_update" : "goal_create";
      await request("/api/workspace/goals", {
        method: "POST",
        body: JSON.stringify({ ...draft, kind, ...(goalEditor?.id ? { id: goalEditor.id } : {}) }),
      });
      setGoalEditor(null);
      setNotice(goalEditor?.id ? "Goal updated." : "Goal created.");
      await refresh({ preserveNotice: true });
    } catch (error) {
      setNotice(error.message || "Could not save this goal.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteGoal(goal) {
    if (!window.confirm("Delete “" + goal.title + "” and all of its key results? This cannot be undone.")) return;
    setBusy(true);
    try {
      await request("/api/workspace/goals", { method: "POST", body: JSON.stringify({ kind: "goal_delete", id: goal.id }) });
      setNotice("Goal deleted.");
      if (expandedGoalId === goal.id) setExpandedGoalId(null);
      await refresh({ preserveNotice: true });
    } catch (error) {
      setNotice(error.message || "Could not delete this goal.");
    } finally {
      setBusy(false);
    }
  }

  async function saveKeyResult(goalId, draft) {
    setBusy(true);
    try {
      await request("/api/workspace/goals", {
        method: "POST",
        body: JSON.stringify({ ...draft, kind: "key_result_create", goal_id: goalId }),
      });
      setAddingKeyResultTo(null);
      setNotice("Key result added.");
      await refresh({ preserveNotice: true });
    } catch (error) {
      setNotice(error.message || "Could not add this key result.");
    } finally {
      setBusy(false);
    }
  }

  async function updateKeyResult(item) {
    const value = progressDrafts[item.id] ?? String(item.current_value);
    if (value === "" || !Number.isFinite(Number(value))) { setNotice("Enter a valid current value."); return; }
    setBusy(true);
    try {
      await request("/api/workspace/goals", {
        method: "POST",
        body: JSON.stringify({ kind: "key_result_update", id: item.id, current_value: Number(value) }),
      });
      setNotice("Key result progress updated.");
      setProgressDrafts((current) => { const next = { ...current }; delete next[item.id]; return next; });
      await refresh({ preserveNotice: true });
    } catch (error) {
      setNotice(error.message || "Could not update key result progress.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteKeyResult(item) {
    if (!window.confirm("Delete the key result “" + item.title + "”?")) return;
    setBusy(true);
    try {
      await request("/api/workspace/goals", { method: "POST", body: JSON.stringify({ kind: "key_result_delete", id: item.id }) });
      setNotice("Key result deleted.");
      await refresh({ preserveNotice: true });
    } catch (error) {
      setNotice(error.message || "Could not delete this key result.");
    } finally {
      setBusy(false);
    }
  }

  if (!workspaceId && !loading) return <section className="panel"><p className="empty-state">Select a workspace to manage goals.</p></section>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="stats-grid">
        <article className="stat-card"><div className="stat-top"><span className="stat-icon orange"><Target size={17} /></span></div><p>Goals in progress</p><div className="stat-number">{activeGoals.length}</div></article>
        <article className="stat-card"><div className="stat-top"><span className="stat-icon green"><TrendingUp size={17} /></span></div><p>Average progress</p><div className="stat-number">{averageProgress}%</div></article>
        <article className="stat-card"><div className="stat-top"><span className="stat-icon violet"><Check size={17} /></span></div><p>Key results</p><div className="stat-number">{keyResults.length}</div></article>
        <article className="stat-card"><div className="stat-top"><span className="stat-icon pink"><CircleAlert size={17} /></span></div><p>At-risk goals</p><div className="stat-number">{atRiskGoals.length}</div></article>
      </div>

      <section className="panel">
        <div className="panel-heading" style={{ alignItems: "center" }}>
          <div><h2>Goals & OKRs</h2><p>Set outcomes, assign owners, and measure progress with key results.</p></div>
          <button className="primary-button" type="button" onClick={() => setGoalEditor({})} disabled={busy}><Plus size={14} /> Create goal</button>
        </div>
        {notice && <div role="status" style={{ margin: "0 0 12px", padding: "10px 12px", border: "1px solid var(--line, #343b3d)", borderRadius: 9, fontSize: 12, color: "var(--muted, #a3abad)" }}>{notice}</div>}
        {goalEditor && <GoalForm key={goalEditor.id || "new"} initial={goalEditor.id ? goalEditor : null} members={members} currentUserId={currentUserId} busy={busy} onSave={saveGoal} onCancel={() => setGoalEditor(null)} />}

        {loading ? <p className="empty-state">Loading workspace goals…</p> : !goals.length && !goalEditor ? (
          <div style={{ padding: "36px 12px", textAlign: "center" }}>
            <span className="stat-icon orange" style={{ margin: "0 auto 12px" }}><Target size={20} /></span>
            <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>No goals yet</h3>
            <p className="empty-state" style={{ margin: 0 }}>Create a goal for your team, then add measurable key results to track its progress.</p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 12, marginTop: goalEditor ? 14 : 2 }}>
            {goals.map((goal) => {
              const expanded = expandedGoalId === goal.id;
              const owner = goal.owner_name || goal.owner_email || "No owner assigned";
              const color = statusColors[goal.status] || statusColors.draft;
              return (
                <article key={goal.id} style={{ border: "1px solid var(--line, #343b3d)", borderRadius: 12, padding: 15, background: "var(--surface, #171b1d)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0, flex: "1 1 250px" }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <h3 style={{ margin: 0, fontSize: 15, lineHeight: 1.35 }}>{goal.title}</h3>
                        <span style={{ padding: "4px 8px", borderRadius: 999, color, background: color + "18", fontSize: 10, fontWeight: 750 }}>{statusLabels[goal.status] || goal.status}</span>
                      </div>
                      {goal.description && <p style={{ margin: "7px 0 0", color: "var(--muted, #a3abad)", fontSize: 12, lineHeight: 1.55 }}>{goal.description}</p>}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", marginTop: 9, color: "var(--muted, #a3abad)", fontSize: 11 }}>
                        <span>Owner: {owner}</span>
                        <span><CalendarDays size={12} style={{ verticalAlign: "-2px" }} /> {goal.start_date ? String(goal.start_date).slice(0, 10) : "No start date"} – {goal.due_date ? String(goal.due_date).slice(0, 10) : "No due date"}</span>
                        <span>{goal.key_result_count} key result{goal.key_result_count === 1 ? "" : "s"}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                      <button type="button" onClick={() => setGoalEditor(goal)} style={buttonStyle} disabled={busy}><Pencil size={13} /> Edit</button>
                      <button type="button" onClick={() => deleteGoal(goal)} style={buttonStyle} disabled={busy} aria-label={"Delete " + goal.title}><Trash2 size={13} /></button>
                      <button type="button" onClick={() => setExpandedGoalId(expanded ? null : goal.id)} style={buttonStyle} aria-expanded={expanded}><ChevronDown size={14} style={{ transform: expanded ? "rotate(180deg)" : "none" }} /> {expanded ? "Hide key results" : "View key results"}</button>
                    </div>
                  </div>
                  <div style={{ marginTop: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 11, marginBottom: 7, color: "var(--muted, #a3abad)" }}><span>Overall progress</span><b style={{ color: "var(--text, #f4f5f5)" }}>{goal.progress}%</b></div>
                    <div className="focus-progress"><span style={{ width: goal.progress + "%" }} /></div>
                  </div>
                  {expanded && (
                    <div style={{ borderTop: "1px solid var(--line, #343b3d)", marginTop: 15, paddingTop: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <div><b style={{ fontSize: 13 }}>Key results</b><p style={{ margin: "3px 0 0", color: "var(--muted, #a3abad)", fontSize: 11 }}>Progress is measured from each starting value to its target.</p></div>
                        <button type="button" style={buttonStyle} onClick={() => setAddingKeyResultTo(addingKeyResultTo === goal.id ? null : goal.id)} disabled={busy}><Plus size={13} /> Add key result</button>
                      </div>
                      {!goal.key_results?.length && <p className="empty-state" style={{ padding: "13px 0" }}>No key results have been added to this goal.</p>}
                      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                        {(goal.key_results || []).map((item) => {
                          const currentValue = progressDrafts[item.id] ?? String(item.current_value);
                          const suffix = item.unit || (item.metric_type === "percentage" ? "%" : item.metric_type === "currency" ? "currency" : "");
                          return (
                            <div key={item.id} style={{ borderTop: "1px solid var(--line, #343b3d)", paddingTop: 11 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                                <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                                  <b style={{ fontSize: 12 }}>{item.title}</b>
                                  {item.description && <p style={{ margin: "4px 0", color: "var(--muted, #a3abad)", fontSize: 11 }}>{item.description}</p>}
                                  <p style={{ margin: "4px 0 0", color: "var(--muted, #a3abad)", fontSize: 10 }}>Owner: {item.owner_name || item.owner_email || "No owner assigned"} · {item.current_value}{suffix ? " " + suffix : ""} / {item.target_value}{suffix ? " " + suffix : ""}</p>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                                  <button type="button" style={{ ...buttonStyle, padding: "6px 8px" }} disabled={busy} onClick={() => deleteKeyResult(item)} aria-label={"Delete " + item.title}><Trash2 size={12} /></button>
                                </div>
                              </div>
                              <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 9, flexWrap: "wrap" }}>
                                <div className="focus-progress" style={{ flex: "1 1 120px" }}><span style={{ width: item.progress + "%" }} /></div>
                                <b style={{ fontSize: 11, minWidth: 34 }}>{item.progress}%</b>
                                <input aria-label={"Current value for " + item.title} type="number" step="any" value={currentValue} onChange={(event) => setProgressDrafts((current) => ({ ...current, [item.id]: event.target.value }))} style={{ ...inputStyle, width: 110 }} />
                                <button type="button" style={{ ...buttonStyle, padding: "7px 9px" }} onClick={() => updateKeyResult(item)} disabled={busy || currentValue === String(item.current_value)}><Check size={13} /> Update</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {addingKeyResultTo === goal.id && <KeyResultForm members={members} busy={busy} onSave={(draft) => saveKeyResult(goal.id, draft)} onCancel={() => setAddingKeyResultTo(null)} />}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      <p style={{ fontSize: 11, lineHeight: 1.5, color: "var(--muted, #929b9f)", margin: 0 }}>Goal progress is the average of its key-result progress. A goal without key results remains at 0% until measurable outcomes are added.</p>
    </div>
  );
}
