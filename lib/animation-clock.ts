/** Starts follower animations on a leader animation's clock once the leader is ready, and leaves them on their own clocks if the leader is cancelled first. */

export function followClock(leader: Animation, followers: Animation[]) {
  leader.ready.then(
    () => { for (const follower of followers) follower.startTime = leader.startTime; },
    // Removing the leader's element cancels it before it is ready, which rejects `ready` with an AbortError.
    () => {},
  );
}
