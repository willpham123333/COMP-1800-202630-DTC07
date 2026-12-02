// Demo 06 auth checks, Demo 07 document reads, Demo 09 arrayUnion writes.
// Named imports bring in the shared Firebase instances and SDK helpers.
// export lets other modules import a function by name. An async function always
// returns a Promise, and await pauses that function until the operation settles.
import { auth, db } from "./firebaseAPI.js";
import { onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, getDocs, setDoc, arrayUnion, serverTimestamp, runTransaction } from "firebase/firestore";

/**
 * Registers a Firebase sign-in listener and redirects signed-out visitors to login.
 * This function sets up the listener immediately. Firebase reports the user later.
 * @param {Function} callback Function to call with the signed-in Firebase user.
 */
export function requireUser(callback) {
  // Firebase passes a User when signed in, or null when signed out.
  onAuthStateChanged(auth, function(user) {
    if (!user) {
      window.location.href = "login.html";
      return;
    }
    callback(user);
  });
}

export async function loadLesson(lessonId) {
  const snapshot = await getDoc(doc(db, "Lessons", lessonId));
  return snapshot.data();
}

export async function readLessonTaskCounts() {
  const lessons = await getDocs(collection(db, "Lessons"));
  return new Map(lessons.docs.map(lesson => [lesson.id, lesson.data().Steps?.length ?? 0]));
}

export function countCompletedTasks(progress, total) {
  const completed = new Set(progress?.completedTasks || []);
  let count = 0;
  for (let i = 1; i <= total; i++) {
    if (completed.has("task-" + i)) count++;
  }
  return count;
}

/**
 * Builds a reference to USER/{uid}/skills/{skillId}.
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
      completedTasks: [],
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true });
  }
  // Returning the Promise lets the caller await the progress data directly.
  return readProgress(user, skillId);
}

/**
 * Saves a task and checks whether the completed task count matches the lesson task count.
 * @param {import("firebase/auth").User} user Signed-in user completing the task.
 * @param {string} skillId ID of the skill containing the task.
 * @param {string} taskId ID of the completed task, such as "task-1".
 * @param {string} taskName Task description stored alongside the completion IDs.
 * @param {number} total Number of steps in the loaded lesson.
 * @param {boolean} hasQuiz Whether the lesson requires a quiz.
 * @returns {Promise<object>} Progress read after saving the task and any completion updates.
 */
export async function completeTask(user, skillId, taskId, taskName, total, hasQuiz) {
  const reference = progressRef(user, skillId);
  // Demo 09: arrayUnion prevents duplicate completion IDs.
  await setDoc(reference, {
    completedTasks: arrayUnion(taskId),
    completedTaskNames: arrayUnion(taskName),
    updatedAt: serverTimestamp()
  }, { merge: true });
  // Read after the write so the count includes the task just saved.
  const progress = await readProgress(user, skillId);
  if (hasQuiz || total <= 0 || countCompletedTasks(progress, total) !== total) return progress;

  return finishSkill(user, skillId, total);
}

export async function finishSkill(user, skillId, total, quizPassed = false) {
  const reference = progressRef(user, skillId);
  const profile = doc(db, "USER", user.uid);
  await runTransaction(db, async transaction => {
    const progress = (await transaction.get(reference)).data();
    if (total <= 0 || countCompletedTasks(progress, total) !== total) {
      throw new Error("Complete all steps before finishing the skill.");
    }
    const userProfile = await transaction.get(profile);

    if (!progress.completedAt || (quizPassed && !progress.quizPassed)) {
      transaction.update(reference, {
        completedAt: progress.completedAt ?? serverTimestamp(),
        ...(quizPassed && { quizPassed: true }),
        updatedAt: serverTimestamp()
      });
    }
    if (!userProfile.data()?.badges?.includes(skillId)) {
      transaction.update(profile, { badges: arrayUnion(skillId) });
    }
  });
  return readProgress(user, skillId);
}

export function passQuiz(user, skillId, total) {
  return finishSkill(user, skillId, total, true);
}

/**
 * Loads the skill catalog and saved records, then calculates totals for Progress and Profile.
 * @param {import("firebase/auth").User} user Signed-in user whose uid selects the summary records.
 * @returns {Promise<object>} Skill snapshots, progress indexed by skill ID, counts, and a percentage.
 */
export async function readSummary(user) {
  const [skills, progress, lessonTaskCounts] = await Promise.all([
    getDocs(collection(db, "skills")),
    getDocs(collection(db, "USER", user.uid, "skills")),
    readLessonTaskCounts()
  ]);
  let completed = 0;
  let started = 0;
  let completedTasks = 0;
  let totalTasks = 0;
  const records = {};
  // This synchronous callback indexes each saved document by its skill ID
  // so the catalog loop can look it up by snapshot.id.
  progress.forEach(function(snapshot) {
    records[snapshot.id] = snapshot.data();
  });
  // This synchronous callback combines one catalog document with its saved record.
  // A skill without a saved record contributes to the total but has zero completed tasks.
  skills.forEach(function(snapshot) {
    const total = lessonTaskCounts.get(snapshot.data().LessonId) ?? 0;
    const saved = records[snapshot.id];
    totalTasks = totalTasks + total;
    if (saved) {
      // Count the saved task IDs. A missing completedTasks field counts as zero.
      const count = countCompletedTasks(saved, total);
      completedTasks = completedTasks + count;
      if (saved.completedAt) completed = completed + 1;
      else started = started + 1;
    }
  });
  let percent = 0;
  if (totalTasks > 0) percent = completedTasks / totalTasks * 100;
  return { skills, records, lessonTaskCounts, completed, started, percent, completedTasks, totalTasks };
}
