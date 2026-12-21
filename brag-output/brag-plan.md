# Brag plan: Chess With Friends (v2)
Tone: default, punchy. 1920x1080, 30fps, 20s, 120 BPM; every cut on a beat.
Feedback on v1: "looks AI, too bland". Fix: stop rebuilding fake cards; show the REAL app (run locally, in-memory store, fictional players), with hard cuts, camera punch-ins, screen shake, grain and kinetic type.
1. 0-2.5 Hook: "Your friends think they can play." (slam-in words, gold PLAY + shake)
2. 2.5-8 Real replay of Legal's mate stepping ply by ply, punch into the red king, "Checkmate.", then the real result panel (Rating +129)
3. (cut) leaderboard/streak scene removed: it speaks to existing players, not strangers
4. 8-11 Real Damage Report card (Brutal 76, "No queen from move 6...")
5. 11-14 Montage on 1s cuts: Rivalries (kasper 1-4 nova), Reels, Puzzles
6. 14-18 Outro + CTA: "Chess. With friends", "Free. No ads. Send a link, start playing.", PLAY NOW button, chess-with-friends-dj9o.onrender.com
Privacy: all players (maya, theo, ada, kasper, nova, leo) are fictional, created by work/capture2.js on a fresh in-memory server. The second Damage card (profanity) is cropped out.
Rebuild: node work/capture2.js (screens), node work/render2.js (frames), python3 work/audio2.py, then ffmpeg.
