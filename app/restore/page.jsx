"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const COLLECTIONS = ["members", "projects", "tasks", "notes", "task_comments", "activity", "billing_payments"];

function validateBackup(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The selected file is not a valid DailyManager backup.");
  if (value.version !== 1) throw new Error("This backup version is not supported. Only version 1 can be previewed.");
  if (value.format === "DailyManager workspace export") {
    if (!value.workspace || typeof value.workspace !== "object" || !value.workspace.id) throw new Error("The workspace export is missing its workspace identity.");
    const counts = {};
    for (const key of COLLECTIONS) {
      if (value[key] !== undefined && !Array.isArray(value[key])) throw new Error("The " + key.replaceAll("_", " ") + " section must be a list.");
      counts[key] = Array.isArray(value[key]) ? value[key].length : 0;
    }
    return { kind: "Workspace export", workspaceName: value.workspace.name || "Unnamed workspace", workspaceId: String(value.workspace.id), timestamp: value.exported_at, counts, pending: 0, warning: "This file may contain historical workspace records and billing history. Preview only: nothing has been imported or changed." };
  }
  if (value.format === "DailyManager on-device backup") {
    const snapshot = value.snapshot;
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new Error("The device backup is missing its saved workspace snapshot.");
    if (!snapshot.workspace || !snapshot.workspace.id) throw new Error("The saved snapshot has no workspace identity.");
    const counts = {
      members: Array.isArray(snapshot.members) ? snapshot.members.length : 0,
      projects: Array.isArray(snapshot.projects) ? snapshot.projects.length : 0,
      tasks: Array.isArray(snapshot.tasks) ? snapshot.tasks.length : 0,
      notes: Array.isArray(snapshot.notes) ? snapshot.notes.length : 0,
      task_comments: 0,
      activity: 0,
      billing_payments: 0
    };
    const pending = Array.isArray(value.pending_offline_changes) ? value.pending_offline_changes.length : 0;
    const completeness = value.snapshot_completeness || snapshot.snapshot_meta || null;
    if (value.pending_offline_changes !== undefined && !Array.isArray(value.pending_offline_changes)) throw new Error("Pending offline changes must be a list.");
    const partial = completeness?.complete === false;
    const warning = [partial ? "This device snapshot is incomplete: some workspace records were not included in the local cache." : "", pending ? "This backup contains queued offline changes. They are not replayed by this preview and must be reconciled carefully before any restore." : "", "This is a local device snapshot. Preview only: nothing has been imported or changed."].filter(Boolean).join(" ");
    return { kind: "On-device backup", workspaceName: snapshot.workspace.name || "Unnamed workspace", workspaceId: String(value.workspace_id || snapshot.workspace.id), timestamp: value.exported_at || value.saved_at, counts, pending, completeness, warning };
  }
  throw new Error("Unrecognized backup format. Choose a DailyManager workspace export or on-device backup.");
}

export default function RestorePreviewPage() {
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [backupPayload, setBackupPayload] = useState(null);
  const [serverPreview, setServerPreview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restorePhrase, setRestorePhrase] = useState("");
  const [restoreResult, setRestoreResult] = useState(null);

  async function inspectFile(event) {
    const file = event.target.files?.[0];
    setPreview(null);
    setBackupPayload(null);
    setServerPreview(null);
    setRestoreConfirmed(false);
    setRestorePhrase("");
    setRestoreResult(null);
    setError("");
    setFileName(file?.name || "");
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("This file is larger than 15 MB. Choose a smaller backup file.");
      return;
    }
    setReading(true);
    try {
      const parsed = JSON.parse(await file.text());
      setPreview(validateBackup(parsed));
      setBackupPayload(parsed);
    } catch (reason) {
      setError(reason instanceof SyntaxError ? "The file is not valid JSON. It may be damaged or incomplete." : reason.message || "Could not inspect this backup.");
    } finally {
      setReading(false);
    }
  }


  async function checkAgainstWorkspace() {
    if (!backupPayload || checking) return;
    setChecking(true);
    setError("");
    setServerPreview(null);
    setRestoreConfirmed(false);
    setRestorePhrase("");
    setRestoreResult(null);
    try {
      const response = await fetch("/api/workspace/restore/preview", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backupPayload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not check this backup against the workspace.");
      setServerPreview(result);
    } catch (reason) {
      setError(reason.message || "Could not run the conflict check.");
    } finally {
      setChecking(false);
    }
  }



  async function restoreBackup() {
    if (!backupPayload || !serverPreview?.preview_token || !restoreConfirmed || restorePhrase !== "RESTORE" || restoring) return;
    setRestoring(true);
    setError("");
    setRestoreResult(null);
    try {
      const response = await fetch("/api/workspace/restore", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          backup: backupPayload,
          preview_token: serverPreview.preview_token,
          confirmation: restorePhrase,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not restore this backup.");
      setRestoreResult(result);
      setServerPreview(null);
      setRestoreConfirmed(false);
      setRestorePhrase("");
    } catch (reason) {
      setError(reason.message || "Could not restore this backup.");
    } finally {
      setRestoring(false);
    }
  }

  const totalRecords = useMemo(() => preview ? Object.values(preview.counts).reduce((sum, count) => sum + count, 0) : 0, [preview]);

  return (
    <main style={{minHeight:"100vh",background:"#0b0d0e",color:"#f4f2ef",padding:"clamp(20px,5vw,56px)",fontFamily:"Arial,sans-serif"}}>
      <div style={{maxWidth:760,margin:"0 auto"}}>
        <Link href="/" style={{color:"#f0a77f",textDecoration:"none",fontSize:13}}>← Back to DailyManager</Link>
        <p style={{marginTop:36,fontSize:11,letterSpacing:2,color:"#f0a77f",fontWeight:800}}>WORKSPACE SAFETY</p>
        <h1 style={{fontSize:"clamp(30px,6vw,46px)",letterSpacing:-1.5,margin:"8px 0 12px"}}>Inspect a backup</h1>
        <p style={{color:"#aeb5b7",lineHeight:1.7,maxWidth:620}}>Choose a DailyManager backup to check its format, workspace identity and record counts before any recovery decision.</p>

        <section style={{marginTop:28,padding:22,border:"1px solid #343a3d",borderRadius:18,background:"#141819"}}>
          <label htmlFor="backup-file" style={{display:"block",fontSize:13,fontWeight:700,marginBottom:12}}>Select backup file (.json)</label>
          <input id="backup-file" type="file" accept=".json,application/json" onChange={inspectFile} style={{display:"block",width:"100%",padding:14,border:"1px dashed #596164",borderRadius:12,background:"#0d1112",color:"#e9eded"}} />
          <p style={{fontSize:11,color:"#879194",lineHeight:1.6,marginBottom:0}}>Maximum file size: 15 MB. The file is read in this browser for inspection; it is not uploaded.</p>
        </section>

        {reading && <p role="status" style={{marginTop:18,color:"#f0c49e"}}>Inspecting backup…</p>}
        {error && <p role="alert" style={{marginTop:18,padding:14,borderRadius:10,border:"1px solid #75443d",background:"#2a1715",color:"#ffb5a6"}}>{error}</p>}

        {preview && <section aria-live="polite" style={{marginTop:20,padding:22,border:"1px solid #3b5148",borderRadius:18,background:"#121a17"}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"center"}}>
            <span style={{fontSize:11,letterSpacing:1.2,color:"#9fe0b7",fontWeight:800}}>BACKUP VALIDATION PASSED</span>
            <span style={{fontSize:11,color:"#aab4b0"}}>{preview.kind}</span>
          </div>
          <h2 style={{fontSize:23,margin:"14px 0 4px"}}>{preview.workspaceName}</h2>
          <p style={{fontSize:11,color:"#aab4b0",overflowWrap:"anywhere",marginTop:4}}>Workspace ID: {preview.workspaceId}</p>
          <p style={{fontSize:12,color:"#aab4b0"}}>File: {fileName}{preview.timestamp ? " · Exported: " + new Date(preview.timestamp).toLocaleString() : ""}</p>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:9,marginTop:20}}>
            {Object.entries(preview.counts).filter(([,count])=>count>0).map(([key,count])=><div key={key} style={{padding:13,borderRadius:11,background:"#1b2420",border:"1px solid #34443c"}}><div style={{fontSize:22,fontWeight:800}}>{count}</div><div style={{fontSize:11,color:"#b3c1b9",marginTop:4,textTransform:"capitalize"}}>{key.replaceAll("_"," ")}</div></div>)}
            <div style={{padding:13,borderRadius:11,background:"#1b2420",border:"1px solid #34443c"}}><div style={{fontSize:22,fontWeight:800}}>{totalRecords}</div><div style={{fontSize:11,color:"#b3c1b9",marginTop:4}}>Total listed records</div></div>
            {preview.pending>0&&<div style={{padding:13,borderRadius:11,background:"#2b2417",border:"1px solid #6b5730"}}><div style={{fontSize:22,fontWeight:800,color:"#f1cf8c"}}>{preview.pending}</div><div style={{fontSize:11,color:"#d8c69e",marginTop:4}}>Pending offline changes</div></div>}
          </div>
          {preview.completeness?.counts && <p style={{fontSize:11,color:"#aab4b0",lineHeight:1.6}}>Snapshot coverage: {preview.completeness.loaded?.tasks ?? preview.counts.tasks}/{preview.completeness.counts.tasks_total ?? "?"} tasks · {preview.completeness.loaded?.notes ?? preview.counts.notes}/{preview.completeness.counts.notes_total ?? "?"} notes · {preview.completeness.loaded?.projects ?? preview.counts.projects}/{preview.completeness.counts.projects_total ?? "?"} projects · {preview.completeness.loaded?.members ?? preview.counts.members}/{preview.completeness.counts.members_total ?? "?"} members.</p>}
          <p style={{fontSize:12,lineHeight:1.65,color:preview.completeness?.complete===false?"#f0c49e":"#d4ddd7",marginTop:18}}>{preview.warning}</p>
          <button type="button" onClick={checkAgainstWorkspace} disabled={checking} style={{marginTop:10,padding:"12px 15px",border:0,borderRadius:10,background:"#ffc09d",color:"#291109",fontWeight:800,cursor:checking?"wait":"pointer"}}>{checking?"Checking workspace…":"Check against my workspace"}</button>
          <p style={{fontSize:11,color:"#aab4b0",lineHeight:1.6}}>This sends the selected backup to a private, owner-only server check. It performs read-only comparisons and makes no database changes.</p>
        </section>}


        {serverPreview && <section aria-live="polite" style={{marginTop:18,padding:20,border:"1px solid #435b4d",borderRadius:14,background:"#111a15"}}>
          <b style={{fontSize:13,color:"#a7e0b8"}}>Read-only workspace conflict check complete</b>
          <p style={{fontSize:12,color:"#c9d5cd",lineHeight:1.6}}>Current workspace: {serverPreview.workspace?.name || "Workspace"} · {serverPreview.total_records} backup records inspected.</p>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:8}}>
            {Object.entries(serverPreview.existing_id_conflicts || {}).map(([key,count])=><div key={key} style={{padding:11,borderRadius:9,background:"#1b2420"}}><b style={{fontSize:19}}>{count}</b><div style={{fontSize:10,color:"#aab4b0",textTransform:"capitalize"}}>{key.replaceAll("_"," ")} ID conflicts</div></div>)}
          </div>
          <p style={{fontSize:12,color:serverPreview.reference_problem_count?"#f0c49e":"#a7e0b8",lineHeight:1.6,marginBottom:4}}>{serverPreview.reference_problem_count} validation issue(s) detected.</p>
          <p style={{fontSize:11,color:"#c9d5cd",lineHeight:1.6}}>Duplicate IDs inside backup: {Object.values(serverPreview.duplicate_source_ids || {}).reduce((sum,count)=>sum+count,0)} · Existing ID matches: {Object.values(serverPreview.existing_id_conflicts || {}).reduce((sum,count)=>sum+count,0)}.</p>
          <p style={{fontSize:12,color:"#c9d5cd",lineHeight:1.6}}>Member matching: {serverPreview.member_mapping?.matched_by_email || 0} of {serverPreview.member_mapping?.source_members || 0} matched by email. Tasks with unrecognized assignee references: {serverPreview.tasks_with_unmapped_assignees || 0}.</p>
          {(serverPreview.member_mapping?.unmatched_members || []).length>0 && <p style={{fontSize:11,color:"#e5c58e",lineHeight:1.6}}>Members needing manual review: {serverPreview.member_mapping.unmatched_members.join(", ")}</p>}
          <p style={{fontSize:11,color:"#aab4b0",lineHeight:1.6}}>Recovery scope: projects, tasks, notes and comments only. Billing history, subscriptions, historical activity, account records, workspace invitations and offline mutation queues are not imported.</p>
          {(serverPreview.reference_problems || []).length>0 && <ul style={{fontSize:11,color:"#d8c7ad",lineHeight:1.6,paddingLeft:18}}>{serverPreview.reference_problems.map((problem,index)=><li key={index}>{problem}</li>)}</ul>}
          <p style={{fontSize:11,color:"#aab4b0",lineHeight:1.6,marginBottom:0}}>No records were inserted, updated or deleted. {serverPreview.recommendation}</p>
          {serverPreview.preview_token ? <div style={{marginTop:18,padding:16,border:"1px solid #6b5730",borderRadius:12,background:"#211d16"}}>
            <b style={{fontSize:13,color:"#f0d09b"}}>Append-only restore is available</b>
            <p style={{fontSize:12,color:"#d8c69e",lineHeight:1.65}}>Restoring creates new copies with new IDs. It does not overwrite or delete current records. Existing ID matches will still be added as separate copies. Restored task comments will be attributed to you, and unmatched assignees will be left unassigned.</p>
            <label style={{display:"flex",alignItems:"flex-start",gap:9,fontSize:12,color:"#e3d8c4",lineHeight:1.55}}>
              <input type="checkbox" checked={restoreConfirmed} onChange={event=>setRestoreConfirmed(event.target.checked)} style={{marginTop:2}}/>
              I understand this will add a second copy of the selected backup records to this workspace.
            </label>
            <label style={{display:"grid",gap:7,fontSize:12,color:"#e3d8c4",marginTop:12}}>
              Type RESTORE to confirm
              <input value={restorePhrase} onChange={event=>setRestorePhrase(event.target.value)} autoComplete="off" spellCheck={false} placeholder="RESTORE" style={{width:"100%",padding:11,border:"1px solid #6b5730",borderRadius:9,background:"#11100e",color:"#fff"}}/>
            </label>
            <button type="button" onClick={restoreBackup} disabled={!restoreConfirmed || restorePhrase!=="RESTORE" || restoring} style={{marginTop:12,padding:"12px 15px",border:0,borderRadius:10,background:!restoreConfirmed || restorePhrase!=="RESTORE" || restoring?"#635647":"#ffc09d",color:"#291109",fontWeight:800,cursor:!restoreConfirmed || restorePhrase!=="RESTORE" || restoring?"not-allowed":"pointer",opacity:!restoreConfirmed || restorePhrase!=="RESTORE" || restoring ? 0.65 : 1}}>{restoring?"Restoring…":"Restore backup as new copies"}</button>
            <p style={{fontSize:11,color:"#c9bda7",lineHeight:1.6,marginBottom:0}}>This confirmation expires after 15 minutes. The server rechecks the backup and current workspace inside a database transaction before writing.</p>
          </div> : <p style={{fontSize:12,color:"#e5c58e",lineHeight:1.6,marginTop:12}}>Restore is unavailable because this backup has validation issues or contains pending offline changes. Resolve those items and run a fresh check.</p>}
        </section>}

        <section style={{marginTop:20,padding:18,border:"1px solid #5c4b31",borderRadius:14,background:"#211d16"}}>
          <b style={{fontSize:13,color:"#f0d09b"}}>Recovery safety rules</b>
          <p style={{fontSize:12,color:"#c9bda7",lineHeight:1.7,marginBottom:0}}>Recovery is append-only. Existing records are never replaced or deleted. The server uses a time-limited confirmation tied to this exact backup and workspace, maps members by email, and commits all supported records in one transaction. Billing history, subscription details, past activity, invitations, user accounts and pending offline changes are excluded.</p>
        </section>
        {restoreResult && <section role="status" aria-live="polite" style={{marginTop:18,padding:20,border:"1px solid #3b7952",borderRadius:14,background:"#111a15"}}>
          <b style={{fontSize:13,color:"#a7e0b8"}}>Backup restore completed</b>
          <p style={{fontSize:12,color:"#d4ddd7",lineHeight:1.6}}>{restoreResult.message}</p>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:8}}>
            {Object.entries(restoreResult.inserted || {}).map(([key,count])=><div key={key} style={{padding:11,borderRadius:9,background:"#1b2420"}}><b style={{fontSize:19}}>{count}</b><div style={{fontSize:10,color:"#aab4b0",textTransform:"capitalize"}}>{key.replaceAll("_"," ")}</div></div>)}
          </div>
          <p style={{fontSize:11,color:"#aab4b0",lineHeight:1.6,marginBottom:0}}>Restore operation: {restoreResult.restore_id} · Refresh DailyManager to load the restored records.</p>
        </section>}
      </div>
    </main>
  );
}
