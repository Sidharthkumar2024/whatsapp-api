"use client";
import {useCallback,useEffect,useRef,useState} from "react";
/** A tab-unlocked Web Audio ringtone, never a claim of OS/native background ringing. */
export function useCallRingtone(ringing:boolean,accountKey:string|undefined){
 const context=useRef<AudioContext|null>(null),oscillators=useRef<Set<OscillatorNode>>(new Set());
 const [enabled,setEnabled]=useState(false),[error,setError]=useState("");
 const stop=useCallback(()=>{for(const oscillator of oscillators.current){try{oscillator.stop();}catch{/* already stopped */}}oscillators.current.clear();},[]);
 useEffect(()=>{setEnabled(false);stop();void context.current?.close().catch(()=>undefined);context.current=null;return()=>{stop();void context.current?.close().catch(()=>undefined);context.current=null;};},[accountKey,stop]);
 const enable=async()=>{setError("");try{context.current??=new AudioContext();await context.current.resume();setEnabled(context.current.state==="running");if(context.current.state!=="running")setError("Allow sound in this browser tab.");}catch{setError("Ringtone audio is unavailable in this browser.");}};
 const disable=()=>{setEnabled(false);stop();};
 useEffect(()=>{
  if(!ringing||!enabled||context.current?.state!=="running"){stop();return;}
  const play=()=>{const ctx=context.current;if(!ctx||ctx.state!=="running")return;const tone=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;tone.frequency.value=660;gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(0.04,now+0.03);gain.gain.setValueAtTime(0.04,now+0.25);gain.gain.linearRampToValueAtTime(0,now+0.35);tone.connect(gain);gain.connect(ctx.destination);oscillators.current.add(tone);tone.onended=()=>{oscillators.current.delete(tone);tone.disconnect();gain.disconnect();};tone.start(now);tone.stop(now+0.4);};
  play();const timer=setInterval(play,2400);return()=>{clearInterval(timer);stop();};
 },[ringing,enabled,stop]);
 return{enabled,error,enable,disable};
}
