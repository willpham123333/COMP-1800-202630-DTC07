// Demo 06 auth checks, Demo 07 document reads, Demo 09 arrayUnion writes.
// Named imports bring in the shared Firebase instances and SDK helpers.
// export lets other modules import a function by name. An async function always
// returns a Promise, and await pauses that function until the operation settles.
import { auth, db } from "./firebaseAPI.js";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc, arrayUnion, serverTimestamp } from "firebase/firestore";

// Starter task text belongs to the interface; completions are stored per user.
const starterTasks = {
    "cooking-basics": [
        "Wash your hands and clean the kitchen work surface.",
        "Choose a simple recipe and gather its ingredients and equipment.",
        "Prepare the recipe, following its cooking and food safety instructions.",
        "Clean the equipment and store leftovers safely."
    ],
    "household-basics": [
        "Choose one small area of your home to tidy.",
        "Sort the items and return them to their proper places.",
        "Clean the surfaces using the product label instructions.",
        "Make a weekly reminder to maintain this area."
    ],
    "time-management": [
        "List the tasks you need to finish today.",
        "Choose your most important task and estimate how long it will take.",
        "Schedule a focused work session and complete that task.",
        "Review your day and plan one improvement for tomorrow."
    ]
};

/**
 * Registers a Firebase sign-in listener and redirects signed-out visitors to login.
 * This function sets up the listener immediately. Firebase reports the user later.
 * @param {Function} callback Function to call with the signed-in Firebase user.
 */
export function requireUser(callback) {
    // Firebase passes a User when signed in, or null when signed out.
    onAuthStateChanged(auth, function (user) {
        if (!user) {
            window.location.href = "login.html";
            return;
        }
        callback(user);
    });
}

/**
 * Synchronously looks up the local task list and returns an empty array for an unknown ID.
 * @param {string} skillId Firestore skill document ID, such as "cooking-basics".
 * @returns {string[]} Task descriptions from starterTasks.
 */
export function tasksFor(skillId) {
    return starterTasks[skillId] || [];
}

/**
 * Synchronously builds a reference to one UserProgress document. No database read occurs here.
 * @param {import("firebase/auth").User} user Signed-in user whose uid identifies the owner.
 * @param {string} skillId Skill document ID used as the progress document ID.
 * @returns {import("firebase/firestore").DocumentReference} Reference used by getDoc and setDoc.
 */
export function progressRef(user, skillId) {
    return doc(db, "USER", user.uid, "skills", skillId);
}

/**
 * Reads one saved progress document. await waits for getDoc to return a snapshot.
 * @param {import("firebase/auth").User} user Signed-in user whose progress is being read.
 * @param {string} skillId ID of the skill whose progress is being read.
 * @returns {Promise<object>} Saved progress data, or an empty completedTasks list for a new skill.
 */
export async function readProgress(user, skillId) {
    const snapshot = await getDoc(progressRef(user, skillId));
    if (snapshot.exists()) return snapshot.data();
    return { completedTasks: [] };
}

/**
 * Loads progress and creates a starter document if this user has never started the skill.
 * @param {import("firebase/auth").User} user Signed-in user who owns the record.
 * @param {string} skillId ID used to locate this skill's progress document.
 * @param {{name: string}} skill Skill details. This function uses the name for the saved record.
 * @returns {Promise<object>} The progress data returned by readProgress after setup.
 */
export async function startSkill(user, skillId, skill) {
    const reference = progressRef(user, skillId);
    const snapshot = await getDoc(reference);
    if (!snapshot.exists()) {
        await setDoc(reference, {
            owner: user.uid,
            skillId: skillId,
            name: skill.name,
            completedTasks: arrayUnion(),
            startedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        }, { merge: true });
    }
    // Returning the Promise lets the caller await the progress data directly.
    return readProgress(user, skillId);
}

/**
 * Saves a task and checks whether the completed task count matches the local task count.
 * @param {import("firebase/auth").User} user Signed-in user completing the task.
 * @param {string} skillId ID of the skill containing the task.
 * @param {string} taskId ID of the completed task, such as "task-1".
 * @param {string} taskName Task description stored alongside the completion IDs.
 * @returns {Promise<object>} Progress read after saving the task and before the completion and badge writes.
 */
export async function completeTask(user, skillId, taskId, taskName) {
    // Demo 09: arrayUnion prevents duplicate completion IDs.
    await setDoc(progressRef(user, skillId), {
        completedTasks: arrayUnion(taskId),
        completedTaskNames: arrayUnion(taskName),
        updatedAt: serverTimestamp()
    }, { merge: true });
    // Read after the write so the count includes the task just saved.
    const progress = await readProgress(user, skillId);
    if (progress.completedTasks.length === tasksFor(skillId).length) {
    if (!progress.completedAt) {
        await setDoc(progressRef(user, skillId), {
            completedAt: serverTimestamp()
        }, { merge: true });
    }

    await setDoc(doc(db, "USER", user.uid), {
        badges: arrayUnion(skillId)
    }, { merge: true });
}
    return progress;
}

/**
 * Loads the skill catalog and saved records, then calculates totals for Progress and Profile.
 * @param {import("firebase/auth").User} user Signed-in user whose uid selects the summary records.
 * @returns {Promise<object>} Skill snapshots, progress indexed by skill ID, counts, and a percentage.
 */
export async function readSummary(user) {
    const skills = await getDocs(collection(db, "skills"));
    // This summary currently reads USER/{uid}/skills. Individual progress is written under UserProgress.
    const progress = await getDocs(collection(db, "USER", user.uid, "skills"));
    let completed = 0;
    let started = 0;
    let completedTasks = 0;
    let totalTasks = 0;
    const records = {};
    // This synchronous callback indexes each saved document by its skill ID
    // so the catalog loop can look it up by snapshot.id.
    progress.forEach(function (snapshot) {
        records[snapshot.id] = snapshot.data();
    });
    // This synchronous callback combines one catalog document with its saved record.
    // A skill without a saved record contributes to the total but has zero completed tasks.
    skills.forEach(function (snapshot) {
        const total = tasksFor(snapshot.id).length;
        const saved = records[snapshot.id];
        totalTasks = totalTasks + total;
        if (saved) {
            // Count the saved task IDs. A missing completedTasks field counts as zero.
            const count = (saved.completedTasks || []).length;
            completedTasks = completedTasks + count;
            if (total > 0 && count === total) completed = completed + 1;
            else started = started + 1;
        }
    });
    let percent = 0;
    if (totalTasks > 0) percent = completedTasks / totalTasks * 100;
    return { skills, records, completed, started, percent, completedTasks, totalTasks };
}
