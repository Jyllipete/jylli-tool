require(GlobalDependencys:GetDependency("StandardBase"):GetPackageName())

--GAME VARS
fAdditionalFOV_FP = 0
fAdditionalFOV_FPZ1 = 0
fAdditionalFOV_FPZ2 = 0
fAdditionalFOV_TP = 0
fAdditionalFOV_VEH = 0

bAdditionalFOV_FP = false
bAdditionalFOV_FPZ1 = false
bAdditionalFOV_FPZ2 = false
bAdditionalFOV_TP = false
bAdditionalFOV_VEH = false

--ControlVars
bPillarboxFix = false
bFixEnabled = true
bIgnoreWarning = false

bFOV_FP = false
bFOV_FPZ1 = false
bFOV_FPZ2 = false
bFOV_VEH = false
bFOV_TP = false

fFOVScaling = 5

--PROCESS VARS
Process_FriendlyName = Module:GetFriendlyName()
Process_WindowName = "FiveM%R by Cfx.re"
Process_ClassName = "grcWindow"
Process_EXEName = "FiveM.exe"

--INJECTION BEHAVIOUR
InjectDelay = 500
WriteInterval = 200
SearchInterval = 250
SuspendThread = true

--Name                         Manual/Auto/Hybrid  		Steam/Origin/Any                IncludeFile:Configure;Enable;Periodic;Disable;
SupportedVersions = { 		
{"Automatically Detect",       "Hybrid",  			  	"Any",	                        "Configure_SignatureScan;Enable_Inject;Periodic;Disable_Inject;"},
}

function Init_Controls()

	local OffsetX = 15
	local OffsetY = 280
	local OffsetFHX = 15
	local OffsetFHY = 29
	local OffsetItemX = 230
	local OffsetItemY = 19
	local ItemWidth = 180
	local ItemHeight = 14

	DefaultControls.AddHeader("Header_FixesEnableDisable","Individual Fixes",OffsetX,OffsetY,440,17)
	DefaultControls.AddFixToggle("CKFOVFix_FP_Enable","First Person FOV","CKFOVFix_FP_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY + OffsetFHY + (OffsetItemY*0),ItemWidth,ItemHeight, false)
	DefaultControls.AddFixToggle("CKFOVFix_FPZ1_Enable","First Person (Zoom 1) FOV","CKFOVFix_FPZ1_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY + OffsetFHY + (OffsetItemY*1),ItemWidth,ItemHeight, false)
	DefaultControls.AddFixToggle("CKFOVFix_FPZ2_Enable","First Person Aim FOV","CKFOVFix_FPZ2_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY + OffsetFHY + (OffsetItemY*2),ItemWidth,ItemHeight, false)		
	DefaultControls.AddFixToggle("CKFOVFix_VEH_Enable","Vehicle First Person FOV","CKFOVFix_VEH_Changed",OffsetX + OffsetFHX + (OffsetItemX*1),OffsetY + OffsetFHY + (OffsetItemY*0),ItemWidth,ItemHeight, false)
	DefaultControls.AddFixToggle("CKFOVFix_TP_Enable","Third Person FOV","CKFOVFix_TP_Changed",OffsetX + OffsetFHX + (OffsetItemX*1),OffsetY+OffsetFHY + (OffsetItemY*1),ItemWidth,ItemHeight,false)
	DefaultControls.AddFixToggle("CKPillarboxFix_Enable","Pillarboxing Removal","CKPillarboxFix_Changed",OffsetX + OffsetFHX + (OffsetItemX*1),OffsetY + OffsetFHY + (OffsetItemY*2),ItemWidth,ItemHeight,false)
	DefaultControls.AddFixToggle("CKIncreaseFOVLimits_Enable","Increase FOV Limits","CKIncreaseFOVLimits_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY + OffsetFHY + (OffsetItemY*3),ItemWidth,ItemHeight,false)
	
	OffsetX = 15
	OffsetY = 70
	OffsetFHX = 40
	OffsetFHY = 30
	OffsetItemX = 230
	OffsetItemY = 58
	ItemWidth = 125
	ItemHeight = 30
	
	DefaultControls.AddHeader("Header_FOV_FP","FOV adjustment (Additional)",OffsetX,OffsetY,440,17)		
	DefaultControls.AddFOVSlider("FOVSliderFP","FOVSliderFP_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY+OffsetFHY+(OffsetItemY*0),ItemWidth,ItemHeight)	
	DefaultControls.AddFOVSlider("FOVSliderFPZ1","FOVSliderFPZ1_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY+OffsetFHY+(OffsetItemY*1),ItemWidth,ItemHeight)
	DefaultControls.AddFOVSlider("FOVSliderFPZ2","FOVSliderFPZ2_Changed",OffsetX + OffsetFHX + (OffsetItemX*0),OffsetY+OffsetFHY+(OffsetItemY*2),ItemWidth,ItemHeight)
	DefaultControls.AddFOVSlider("FOVSliderVEH","FOVSliderVEH_Changed",OffsetX + OffsetFHX + (OffsetItemX*1),OffsetY+OffsetFHY+(OffsetItemY*0),ItemWidth,ItemHeight)
	DefaultControls.AddFOVSlider("FOVSliderTP","FOVSliderTP_Changed",OffsetX + OffsetFHX + (OffsetItemX*1),OffsetY+OffsetFHY+(OffsetItemY*1),ItemWidth,ItemHeight)		

	UpdateSliderCaptions()
	
	DefaultControls.AddWarning("Anticheat_Warning","The safety of this fix in Online is unknown.",15,400,nil,20)	
end

function Configure_SignatureScan() 


    if bIgnoreWarning == false then
		return ErrorOccurred("Anti-cheat acknowledgement unchecked, aborting Configure_SignatureScan() - carefully consider if you want to proceed.",true)
	end


	LBResultCount = HackTool:SignatureScanMulti("F30F1015????????EB328B4718","PillarboxFix",PAGE_EXECUTE_READWRITE,0x0,Process_EXEName)
	CPillarboxFix = LBResultCount
	
	if LBResultCount > 0 then	
		for i = 1,LBResultCount,1 do
			local tAddress = HackTool:GetAddress( string.format("PillarboxFix%d",i) )
			if tAddress ~= nil then 
				print( tAddress:GetInfo(TYPE_ADDRESS) ) 
			end
		end
	end
	
	LBResultCount = HackTool:SignatureScanMulti("7654488BCFE8????????84C0740C","PillarboxFixF",PAGE_EXECUTE_READWRITE,0xC,Process_EXEName)
	CPillarboxFixF = LBResultCount
	
	if LBResultCount > 0 then	
		for i = 1,LBResultCount,1 do
			local tAddress = HackTool:GetAddress( string.format("PillarboxFixF%d",i) )
			if tAddress ~= nil then 
				print( tAddress:GetInfo(TYPE_ADDRESS) ) 
			end
		end
	end	
	
	local tAddress = HackTool:AddAddress("FP_FOVFix")
	if HackTool:SignatureScan("F30F5C4B24F30F59C1F30F584324F30F1187????0000",tAddress,PAGE_EXECUTE_READWRITE,0xE, Process_EXEName) == 0 then	
		return ErrorOccurred(string.format(SigScanError,tAddress:GetName()))
	else
		print( tAddress:GetInfo(TYPE_ADDRESS))
	end	

	local tAddress = HackTool:AddAddress("VEH_FOVFix")
	if HackTool:SignatureScan("76??0F28??F30F10??????????48????F30F11??????????48",tAddress,PAGE_EXECUTE_READWRITE,0x10, Process_EXEName) == 0 then	
		return ErrorOccurred(string.format(SigScanError,tAddress:GetName()))
	else
		print( tAddress:GetInfo(TYPE_ADDRESS))
	end
	
	local tAddress = HackTool:AddAddress("TP_FOVFix")
	if HackTool:SignatureScan("440F28??48????????????80B8????????0074??80B8????????00",tAddress,PAGE_EXECUTE_READWRITE,0x0, Process_EXEName) == 0 then	
		return ErrorOccurred(string.format(SigScanError,tAddress:GetName()))
	else
		print( tAddress:GetInfo(TYPE_ADDRESS))
	end	

	local tAddress = HackTool:AddAddress("FPZ1_FOVFix")
	if HackTool:SignatureScan("72??8A??????????F30F11??????????A8??74",tAddress,PAGE_EXECUTE_READWRITE,0x8, Process_EXEName) == 0 then	
		return ErrorOccurred(string.format(SigScanError,tAddress:GetName()))
	else
		print( tAddress:GetInfo(TYPE_ADDRESS))
	end

	local tAddress = HackTool:AddAddress("FPZ2_FOVFix")
	if HackTool:SignatureScan("F3440F5CC6F3410F59C0F30F58C6F30F1183????0000",tAddress,PAGE_EXECUTE_READWRITE,0xE, Process_EXEName) == 0 then	
		return ErrorOccurred(string.format(SigScanError,tAddress:GetName()))
	else
		print( tAddress:GetInfo(TYPE_ADDRESS))
	end		

	return true

end


function Enable_Inject() 

	local Variables = HackTool:AllocateMemory("Variables",0)
	Variables:PushFloat("AspectRatio")	
	Variables:PushFloat("FP_FOV_Add")
	Variables:PushFloat("FP_FOV_Current")
	Variables:PushFloat("FP_FOV_Out")
	Variables:PushFloat("FPZ1_FOV_Add")
	Variables:PushFloat("FPZ1_FOV_Current")
	Variables:PushFloat("FPZ1_FOV_Out")
	Variables:PushFloat("FPZ2_FOV_Add")
	Variables:PushFloat("FPZ2_FOV_Current")
	Variables:PushFloat("FPZ2_FOV_Out")	
	Variables:PushFloat("TP_FOV_Add")
	Variables:PushFloat("TP_FOV_Current")
	Variables:PushFloat("TP_FOV_Out")	
	Variables:PushFloat("VEH_FOV_Add")
	Variables:PushFloat("VEH_FOV_Current")
	Variables:PushFloat("VEH_FOV_Out")
	Variables:Allocate()

	ResolutionChanged()
	
	local asm = [[	

		(codecave:jmp)FP_FOVFix,FP_FOVFix_cc:			
			movss [(allocation)Variables->FP_FOV_Current], $$2         $ctx=1
			addss $$2, [(allocation)Variables->FP_FOV_Add]             $ctx=1
			movss [(allocation)Variables->FP_FOV_Out], $$2             $ctx=1			
			%originalcode%
			jmp %returnaddress%
		%end%

		(codecave:jmp)FPZ1_FOVFix,FPZ1_FOVFix_cc:			
			movss [(allocation)Variables->FPZ1_FOV_Current], $$2       $ctx=1
			addss $$2, [(allocation)Variables->FPZ1_FOV_Add]           $ctx=1
			movss [(allocation)Variables->FPZ1_FOV_Out], $$2           $ctx=1			
			%originalcode%
			jmp %returnaddress%
		%end%	

		(codecave:jmp)FPZ2_FOVFix,FPZ2_FOVFix_cc:			
			movss [(allocation)Variables->FPZ2_FOV_Current], $$2       $ctx=1
			addss $$2, [(allocation)Variables->FPZ2_FOV_Add]           $ctx=1
			movss [(allocation)Variables->FPZ2_FOV_Out], $$2           $ctx=1			
			%originalcode%
			jmp %returnaddress%
		%end%		
	
		(codecave:jmp)VEH_FOVFix,VEH_FOVFix_cc:	
			movss [(allocation)Variables->VEH_FOV_Current], $$2        $ctx=1
			addss $$2, [(allocation)Variables->VEH_FOV_Add]            $ctx=1
			movss [(allocation)Variables->VEH_FOV_Out], $$2            $ctx=1
			%originalcode%
			jmp %returnaddress%
		%end%
			
		(codecave:jmp)TP_FOVFix,TP_FOVFix_cc:
			%originalcode%
			movss [(allocation)Variables->TP_FOV_Current], $$1         $ctx=1
			addss $$1, [(allocation)Variables->TP_FOV_Add]             $ctx=1
			movss [(allocation)Variables->TP_FOV_Out], $$1             $ctx=1	
			jmp %returnaddress%	
		%end%	
		]]
	
	if CPillarboxFix > 0 then		
		for i = 1,CPillarboxFix,1 do
			local AddressName = string.format("PillarboxFix%d",i)
			if HackTool:GetAddress( AddressName ) ~= nil then			
				asm = asm .. string.format([[
				(codecave)%s,%s_cc:
					movss $$1, [(allocation)Variables->AspectRatio]
					%%end%%							
				]],AddressName,AddressName)	
			end
			
		end	
	end
	
	if CPillarboxFixF > 0 then		
		for i = 1,CPillarboxFixF,1 do
			local AddressName = string.format("PillarboxFixF%d",i)

			if HackTool:GetAddress( AddressName ) ~= nil then			
				asm = asm .. string.format([[
				(codecave)%s,%s_cc:
					nop
					nop	
					%%end%%			
				]],AddressName,AddressName)	
			end
			
		end	
	end

	if HackTool:CompileAssembly(asm,"Fixes") == nil then
		return ErrorOccurred("Assembly compilation failed...")
	else
		Toggle_CodeCave("PillarboxFix1_cc",bPillarboxFix)
		Toggle_CodeCave("PillarboxFixF1_cc",bPillarboxFix)
		Toggle_CodeCave("PillarboxFix2_cc",bPillarboxFix)
		Toggle_CodeCave("PillarboxFixF2_cc",bPillarboxFix)		
		Toggle_CodeCave("FP_FOVFix_cc",bFOV_FP)
		Toggle_CodeCave("FPZ1_FOVFix_cc",bFOV_FPZ1)
		Toggle_CodeCave("FPZ2_FOVFix_cc",bFOV_FPZ2)
		Toggle_CodeCave("VEH_FOVFix_cc",bFOV_VEH)
		Toggle_CodeCave("TP_FOVFix_cc",bFOV_TP)
	end	
	
	bAdditionalFOV_FP = true
	bAdditionalFOV_FPZ1 = true
	bAdditionalFOV_FPZ2 = true
	bAdditionalFOV_TP = true
	bAdditionalFOV_VEH = true	
		
end

function ApplyFOV(Enabled,bAdditional,fAdditional,Prefix,Label) 

	local Variables = HackTool:GetAllocation("Variables")	
	if Variables then

		if Enabled == true then
			
			if bAdditional == true and Variables[string.format("%s_FOV_Add",Prefix)] then
				Variables[string.format("%s_FOV_Add",Prefix)]:WriteFloat(fAdditional)
				bAdditional = false
			end

			if Variables[Prefix .. "_FOV_Current"] and Variables[string.format("%s_FOV_Out",Prefix)] then			
				PluginViewport:AppendStatusMessage( string.format("     (%s FOV) In=%.2f, Out=%.2f", Label, Variables[string.format("%s_FOV_Current",Prefix)]:ReadFloat(), Variables[string.format("%s_FOV_Out",Prefix)]:ReadFloat()))
			end
			
		end
		
	end
	
	return bAdditional
	
end

function Periodic()

	local Variables = HackTool:GetAllocation("Variables")	
	if Variables then
	
		PluginViewport:AppendStatusMessage( "\r\n" )
	
		if Variables["AspectRatio"] and bPillarboxFix == true then 								
			PluginViewport:AppendStatusMessage( string.format("     (AspectRatio) Aspect=%.4f\r\n", Variables["AspectRatio"]:ReadFloat()))		
		end
		
		local Count = 0

		bAdditionalFOV_VEH = ApplyFOV(bFOV_VEH,bAdditionalFOV_VEH,fAdditionalFOV_VEH,"VEH","Vehicle")
		if bFOV_VEH == true then Count = Count + 1 end
		
		bAdditionalFOV_FP = ApplyFOV(bFOV_FP,bAdditionalFOV_FP,fAdditionalFOV_FP,"FP","First Person")
		if bFOV_FP == true then Count = Count + 1 end
		
		bAdditionalFOV_FPZ1 = ApplyFOV(bFOV_FPZ1,bAdditionalFOV_FPZ1,fAdditionalFOV_FPZ1,"FPZ1","First Person (Z1)")
		if bFOV_FPZ1 == true then Count = Count + 1 end
		
		if Count == 3 then PluginViewport:AppendStatusMessage( "\r\n" ) end		
		
		bAdditionalFOV_FPZ2 = ApplyFOV(bFOV_FPZ2,bAdditionalFOV_FPZ2,fAdditionalFOV_FPZ2,"FPZ2","First Person (Z2)")
		if bFOV_FPZ2 == true then Count = Count + 1 end
		
		if Count == 3 then PluginViewport:AppendStatusMessage( "\r\n" ) end			
		
		bAdditionalFOV_TP = ApplyFOV(bFOV_TP,bAdditionalFOV_TP,fAdditionalFOV_TP,"TP","Third Person")
		if bFOV_TP == true then Count = Count + 1 end

	end
	
end

function Disable_Inject()
	CleanUp()
end

function ResolutionChanged() 

	local Variables = HackTool:GetAllocation("Variables")
	if Variables and Variables["AspectRatio"] then
		Variables["AspectRatio"]:WriteFloat(DisplayInfo:GetAspectRatio())
	end	

end

function CKPillarboxFix_Changed(Sender)
	bPillarboxFix = Toggle_CheckFix(Sender)
	Toggle_CodeCave("PillarboxFix1_cc",bPillarboxFix)
	Toggle_CodeCave("PillarboxFixF1_cc",bPillarboxFix)
	Toggle_CodeCave("PillarboxFix2_cc",bPillarboxFix)
	Toggle_CodeCave("PillarboxFixF2_cc",bPillarboxFix)		
end

function CKFOVFix_FP_Changed(Sender)
	bFOV_FP = Toggle_CheckFix(Sender)
	Toggle_CodeCave("FP_FOVFix_cc",bFOV_FP)	
end

function CKFOVFix_FPZ1_Changed(Sender)
	bFOV_FPZ1 = Toggle_CheckFix(Sender)
	Toggle_CodeCave("FPZ1_FOVFix_cc",bFOV_FPZ1)	
end

function CKFOVFix_FPZ2_Changed(Sender)
	bFOV_FPZ2 = Toggle_CheckFix(Sender)
	Toggle_CodeCave("FPZ2_FOVFix_cc",bFOV_FPZ2)	
end

function CKFOVFix_VEH_Changed(Sender)
	bFOV_VEH = Toggle_CheckFix(Sender)
	Toggle_CodeCave("VEH_FOVFix_cc",bFOV_VEH)	
end

function CKFOVFix_TP_Changed(Sender)
	bFOV_TP = Toggle_CheckFix(Sender)
	Toggle_CodeCave("TP_FOVFix_cc",bFOV_TP)	
end

function CKIncreaseFOVLimits_Changed(Sender)
	local bIncreaseFOVLimits = Toggle_CheckFix(Sender)
	
	if bIncreaseFOVLimits == true then
		fFOVScaling = 2
	else
		fFOVScaling = 5
	end
	
	UpdateSliderCaptions()
end

function CKAnticheat_Warning_Changed(Sender)
	bIgnoreWarning = Toggle_CheckFix(Sender)
end

function HK_IncreaseFOV()	
	FOVSliderFP:OffsetPosition(1)
end

function HK_DecreaseFOV()	
	FOVSliderFP:OffsetPosition(-1)
end

function FOVSliderFP_Changed(Sender)
	fAdditionalFOV_FP = Round(Sender:GetScaledFloat(fFOVScaling),1)
	lblFOVSliderFP.Caption:SetCaption( string.format("First Person FOV: %.2f",fAdditionalFOV_FP) )	
	bAdditionalFOV_FP = true
	ForceUpdate()			
end

function FOVSliderFPZ1_Changed(Sender)
	fAdditionalFOV_FPZ1 = Round(Sender:GetScaledFloat(fFOVScaling),1)
	lblFOVSliderFPZ1.Caption:SetCaption( string.format("First Person Zoom FOV: %.2f",fAdditionalFOV_FPZ1) )	
	bAdditionalFOV_FPZ1 = true
	ForceUpdate()			
end

function FOVSliderFPZ2_Changed(Sender)
	fAdditionalFOV_FPZ2 = Round(Sender:GetScaledFloat(fFOVScaling),1)
	lblFOVSliderFPZ2.Caption:SetCaption( string.format("First Person Aim FOV: %.2f",fAdditionalFOV_FPZ2) )	
	bAdditionalFOV_FPZ2 = true
	ForceUpdate()			
end

function FOVSliderVEH_Changed(Sender)
	fAdditionalFOV_VEH = Round(Sender:GetScaledFloat(fFOVScaling),1)
	lblFOVSliderVEH.Caption:SetCaption( string.format("Vehicle FOV: %.2f",fAdditionalFOV_VEH) )	
	bAdditionalFOV_VEH = true
	ForceUpdate()			
end

function FOVSliderTP_Changed(Sender)
	fAdditionalFOV_TP = Round(Sender:GetScaledFloat(fFOVScaling),1)
	lblFOVSliderTP.Caption:SetCaption( string.format("Third Person FOV: %.2f",fAdditionalFOV_TP) )	
	bAdditionalFOV_TP = true
	ForceUpdate()			
end

function UpdateSliderCaptions()
	FOVSliderFP_Changed(FOVSliderFP)
	FOVSliderFPZ1_Changed(FOVSliderFPZ1)
	FOVSliderFPZ2_Changed(FOVSliderFPZ2)
	FOVSliderVEH_Changed(FOVSliderVEH)
	FOVSliderTP_Changed(FOVSliderTP)
end

function Init()	
	Init_BaseControls()
	Init_Controls()
end

function DeInit()
	DisableFix()
end



-- ─── Jylli Tool control ────────────────────────────────────────────────────────
-- Added by Jylli Tool (lib/fivem/fov/control.js writes and reads these files; keys and ranges live in lib/fivem/fov/limits.js).
-- The control file holds whole numbers only; anything else is ignored. Nothing is patched without ack=1 (the player's consent)
-- and a fresh beat: if Jylli Tool stops writing for JY_STALE seconds the game's own code is put back.
local JY_CONTROL, JY_STATUS = "jylli-control.txt", "jylli-status.txt"
local JY_STALE = 10
local jyBeat, jyBeatAt, jyScanFailed = nil, 0, false

local jyScan = Configure_SignatureScan
function Configure_SignatureScan()
	local ok = jyScan()
	jyScanFailed = (not ok) and bIgnoreWarning
	return ok
end

local function jyRead()
	local f = io.open(JY_CONTROL, "r")
	if not f then return nil end
	local c = {}
	for line in f:lines() do
		local k, v = line:match("^(%a[%w]*)=(%-?%d+)%s*$")
		if k then c[k] = tonumber(v) end
	end
	f:close()
	if c.beat == nil or c.enable == nil then return nil end
	return c
end

local function jyFov(v)
	if v == nil then return 0 end
	return math.max(-50, math.min(50, v))
end

local function jyCave(flag, want, cave)
	if _G[flag] ~= want then
		_G[flag] = want
		Toggle_CodeCave(cave, want)
	end
end

local function jyValue(prefix, v)
	if _G["fAdditionalFOV_" .. prefix] ~= v then
		_G["fAdditionalFOV_" .. prefix] = v
		_G["bAdditionalFOV_" .. prefix] = true
	end
	jyCave("bFOV_" .. prefix, v ~= 0, prefix .. "_FOVFix_cc")
end

local function jyApply(c)
	jyValue("FP", jyFov(c.fp))
	jyValue("FPZ1", jyFov(c.zoom))
	jyValue("FPZ2", jyFov(c.aim))
	jyValue("VEH", jyFov(c.veh))
	jyValue("TP", c.tpOn == 1 and jyFov(c.tp) or 0)
	local bars = c.bars == 1
	if bPillarboxFix ~= bars then
		bPillarboxFix = bars
		for _, n in ipairs({ "PillarboxFix1_cc", "PillarboxFixF1_cc", "PillarboxFix2_cc", "PillarboxFixF2_cc" }) do
			Toggle_CodeCave(n, bars)
		end
	end
end

local function jyState(on)
	if not on then return "off" end
	if HackTool:GetIsValid() and HackTool:GetAllocation("Variables") then return "working" end
	if jyScanFailed then return "unsupported" end
	return "waiting"
end

function Jy_Tick()
	local c = jyRead()
	if c == nil then return end
	if c.beat ~= jyBeat then
		jyBeat = c.beat
		jyBeatAt = os.time()
	end
	local on = c.enable == 1 and c.ack == 1 and os.time() - jyBeatAt <= JY_STALE
	bIgnoreWarning = c.ack == 1
	if on then jyApply(c) else jyScanFailed = false end
	if on ~= bFixEnabled then
		CheckBox_Enable:SetCheckState(on and 1 or 0)
		CKEnable_Changed(CheckBox_Enable)
	end
	local f = io.open(JY_STATUS, "w")
	if f then
		f:write("state=" .. jyState(on) .. "\nbeat=" .. c.beat .. "\n")
		f:close()
	end
end

local jyInit = Init
function Init()
	jyInit()
	DefaultControls.AddTimer("Jy_Timer", 60002, "Jy_Tick", 250, false)
	Jy_Timer:SetEnabled(true)
	Jy_Tick()
end
