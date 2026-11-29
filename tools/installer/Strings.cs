// All text, English and Finnish. Sentence case, verb-first buttons, no exclamation marks (DESIGN_SYSTEM.md, Voice).
using System.Collections.Generic;

namespace JylliSetup
{
    static class Strings
    {
        public static readonly Dictionary<string, string[]> All = new Dictionary<string, string[]>();

        static void A(string key, string en, string fi) { All.Add(key, new string[] { en, fi }); }

        static Strings()
        {
            A("tagline", "Tune. Monitor. Perform.", "Viritä. Seuraa. Suorita.");
            A("rail_review", "Review", "Tarkista");
            A("rail_install", "Install", "Asenna");
            A("rail_update", "Update", "Päivitä");
            A("rail_repair", "Repair", "Korjaa");
            A("rail_remove", "Remove", "Poista");
            A("rail_done", "Done", "Valmis");
            A("rail_free", "{1} free on {0}", "{0} {1} vapaana");
            A("tip_min", "Minimize", "Pienennä");
            A("tip_close", "Close", "Sulje");
            A("tip_lang", "Vaihda suomeksi", "Switch to English");

            A("w_title", "Install Jylli Tool", "Asenna Jylli Tool");
            A("w_sub", "Tune, monitor and clean your PC from one app. Tweaks are recorded, so you can undo them.", "Viritä, seuraa ja siivoa koneesi yhdessä sovelluksessa. Säädöt kirjataan, joten voit perua ne.");
            A("u_title", "Update to {0}", "Päivitä versioon {0}");
            A("u_sub", "You have {0}. Settings, the change journal and profiles are kept.", "Sinulla on {0}. Asetukset, muutosloki ja profiilit säilyvät.");
            A("r_title", "Repair Jylli Tool", "Korjaa Jylli Tool");
            A("r_sub", "{0} is installed. Repair replaces the program files and keeps your data.", "{0} on asennettu. Korjaus vaihtaa ohjelmatiedostot ja säilyttää tietosi.");
            A("r_sub_unknown", "A copy is installed, but its version can't be read. Repair replaces it with {0}.", "Kopio on asennettu, mutta sen versiota ei voi lukea. Korjaus korvaa sen versiolla {0}.");
            A("d_title", "A newer version is installed", "Uudempi versio on jo asennettu");
            A("d_sub", "This PC has {0}. This installer contains the older {1}.", "Koneella on {0}. Tässä asennusohjelmassa on vanhempi {1}.");
            A("d_warn_title", "You don't need to do anything", "Sinun ei tarvitse tehdä mitään");
            A("d_warn", "Installing {0} replaces the newer program. Settings saved by the newer version may not work in the older one.", "Version {0} asentaminen korvaa uudemman ohjelman. Uudemman version tallentamat asetukset eivät välttämättä toimi vanhemmassa.");
            A("un_title", "Uninstall Jylli Tool", "Poista Jylli Tool");
            A("un_sub", "Removes version {0} from this PC.", "Poistaa version {0} tältä koneelta.");

            A("b_install", "Install", "Asenna");
            A("b_update", "Update", "Päivitä");
            A("b_repair", "Repair", "Korjaa");
            A("b_downgrade", "Install {0} anyway", "Asenna {0} silti");
            A("b_open", "Open Jylli Tool", "Avaa Jylli Tool");
            A("b_uninstall", "Uninstall", "Poista");
            A("b_uninstall_link", "Uninstall…", "Poista…");
            A("b_cancel", "Cancel", "Peruuta");
            A("b_close", "Close", "Sulje");
            A("b_retry", "Try again", "Yritä uudelleen");
            A("b_browse", "Browse…", "Selaa…");
            A("b_change", "Change", "Muuta");
            A("b_hide", "Hide options", "Piilota asetukset");
            A("b_reset", "Use the default folder", "Käytä oletuskansiota");
            A("b_showall", "Show all {0}", "Näytä kaikki {0}");
            A("b_showfewer", "Show fewer", "Näytä vähemmän");
            A("b_folder", "Open folder", "Avaa kansio");
            A("b_log", "Open log", "Avaa loki");
            A("b_copy", "Copy details", "Kopioi tiedot");
            A("b_copied", "Copied", "Kopioitu");

            A("installs_to", "Install folder", "Asennuskansio");
            A("sum_space", "Uses {0}. {1} free on {2}", "Vie {0}. Asemalla {2} vapaana {1}");
            A("sum_full", "Not enough free space", "Vapaata tilaa ei ole tarpeeksi");
            A("sum_need", "Setup needs {0} free on {1} while it works, and {2} is free. Free up space or choose another drive.", "Asennus tarvitsee {0} vapaata tilaa asemalla {1}, ja vapaana on {2}. Vapauta tilaa tai valitse toinen asema.");
            A("sum_need_fixed", "Setup needs {0} free on {1} while it works, and {2} is free. Free up space, then try again.", "Asennus tarvitsee {0} vapaata tilaa asemalla {1}, ja vapaana on {2}. Vapauta tilaa ja yritä uudelleen.");
            A("final_folder", "Installs into {0}", "Asennetaan kansioon {0}");
            A("opt_desktop", "Desktop shortcut", "Työpöydän pikakuvake");
            A("opt_start", "Start menu entry", "Käynnistä-valikon pikakuvake");
            A("opt_launch", "Open Jylli Tool when done", "Avaa Jylli Tool lopuksi");
            A("app_open", "Jylli Tool is open. Setup closes it first.", "Jylli Tool on käynnissä. Asennus sulkee sen ensin.");
            A("app_open_un", "Jylli Tool is open. It is closed first.", "Jylli Tool on käynnissä. Se suljetaan ensin.");
            A("path_Empty", "Choose a folder.", "Valitse kansio.");
            A("path_NotAbsolute", "Enter a full path, such as C:\\Apps\\Jylli Tool.", "Anna koko polku, esimerkiksi C:\\Apps\\Jylli Tool.");
            A("path_Network", "Choose a drive in this PC. Network folders aren't supported.", "Valitse tämän koneen asema. Verkkokansioita ei tueta.");
            A("path_BadCharacters", "The path contains characters Windows doesn't allow.", "Polussa on merkkejä, joita Windows ei salli.");
            A("path_TooLong", "This path is too long. Choose a shorter one.", "Polku on liian pitkä. Valitse lyhyempi.");
            A("path_NoDrive", "That drive isn't available.", "Asema ei ole käytettävissä.");
            A("path_DriveRoot", "Choose a folder, not a whole drive.", "Valitse kansio, älä koko asemaa.");
            A("path_SystemFolder", "Choose a folder outside Windows and temporary folders.", "Valitse kansio Windowsin ja väliaikaiskansioiden ulkopuolelta.");
            A("path_NotWritable", "Setup can't write to this folder.", "Asennus ei voi kirjoittaa tähän kansioon.");

            A("n_title", "What's new", "Mitä uutta");
            A("n_count", "{0} changes since {1}", "{0} muutosta version {1} jälkeen");
            A("tag_new", "New", "Uusi");
            A("tag_improved", "Improved", "Parannus");
            A("tag_fix", "Fix", "Korjaus");
            A("tag_security", "Security", "Tietoturva");
            A("tag_other", "Change", "Muutos");
            A("rc_title", "What repair does", "Mitä korjaus tekee");
            A("rc_replace", "Replaces the program files with a fresh copy of {0}", "Korvaa ohjelmatiedostot version {0} tuoreella kopiolla");
            A("rc_keep", "Keeps your settings, profiles and change journal", "Säilyttää asetukset, profiilit ja muutoslokin");
            A("rc_close", "Closes Jylli Tool while it works", "Sulkee Jylli Toolin työn ajaksi");
            A("rc_folder", "Install folder", "Asennuskansio");

            A("un_program", "Program files", "Ohjelmatiedostot");
            A("un_data", "Settings and history", "Asetukset ja historia");
            A("un_kept", "Kept", "Säilytetään");
            A("un_deleted", "Deleted", "Poistetaan");
            A("un_removed", "Removed", "Poistetaan");
            A("chk_data", "Also delete my settings and history", "Poista myös asetukseni ja historiani");
            A("data_note", "Includes the change journal, profiles, logs and downloaded updates.", "Sisältää muutoslokin, profiilit, lokit ja ladatut päivitykset.");
            A("data_warn", "The change journal is deleted too, so Jylli Tool can't undo those changes even if you install it again.", "Myös muutosloki poistetaan, joten Jylli Tool ei voi kumota muutoksia edes uudelleenasennuksen jälkeen.");
            A("changes_one", "1 change made by Jylli Tool is still in place", "1 Jylli Toolin tekemä muutos on yhä voimassa");
            A("changes_many", "{0} changes made by Jylli Tool are still in place", "{0} Jylli Toolin tekemää muutosta on yhä voimassa");
            A("changes_body", "Uninstalling doesn't undo them. To undo them first, open Jylli Tool and go to System › History.", "Poistaminen ei kumoa niitä. Jos haluat kumota ne ensin, avaa Jylli Tool ja siirry kohtaan Järjestelmä › Historia.");

            A("p_Install", "Installing Jylli Tool", "Asennetaan Jylli Tool");
            A("p_Update", "Updating to {0}", "Päivitetään versioon {0}");
            A("p_Repair", "Repairing Jylli Tool", "Korjataan Jylli Tool");
            A("p_Downgrade", "Installing Jylli Tool {0}", "Asennetaan Jylli Tool {0}");
            A("p_Uninstall", "Uninstalling Jylli Tool", "Poistetaan Jylli Tool");
            A("step_Close", "Close Jylli Tool", "Sulje Jylli Tool");
            A("step_Unpack", "Unpack setup", "Pura asennuspaketti");
            A("step_Remove", "Remove old version", "Poista vanha versio");
            A("step_RemoveUn", "Remove program files", "Poista ohjelmatiedostot");
            A("step_Extract", "Extract files", "Pura tiedostot");
            A("step_Copy", "Copy files", "Kopioi tiedostot");
            A("step_Finish", "Check and finish", "Tarkista ja viimeistele");
            A("step_FinishUn", "Finish", "Viimeistele");
            A("amount", "{0} of {1}", "{0} / {1}");
            A("elapsed", "{0} elapsed", "Kulunut {0}");
            A("keep_open", "Keep this window open until setup finishes.", "Pidä ikkuna auki, kunnes asennus valmistuu.");
            A("cant_stop", "Setup is changing files, so it can't be stopped now.", "Asennus muuttaa tiedostoja, joten sitä ei voi nyt keskeyttää.");

            A("feat_title", "What you get", "Mitä saat");
            A("s1t", "One-click tweaks", "Säädöt yhdellä klikkauksella");
            A("s1d", "Windows tweaks matched to your hardware. Each one can be undone.", "Laitteistoosi sopivat Windows-säädöt. Jokaisen voi perua.");
            A("s2t", "Live hardware monitor", "Laitteiston reaaliaikaseuranta");
            A("s2d", "CPU, GPU, memory and disk sensors, with an in-game FPS overlay.", "Suorittimen, näytönohjaimen, muistin ja levyjen anturit sekä FPS-näyttö pelissä.");
            A("s3t", "Deep clean", "Perusteellinen siivous");
            A("s3d", "Clear temporary files, free standby memory and remove bloatware.", "Tyhjennä väliaikaiset tiedostot, vapauta valmiustilan muisti ja poista turhat ohjelmat.");
            A("s4t", "Built for games", "Tehty peleille");
            A("s4d", "Per-game profiles for Valorant, CS2, Fortnite, FiveM and more.", "Pelikohtaiset profiilit: Valorant, CS2, Fortnite, FiveM ja muut.");
            A("s5t", "Change journal", "Muutosloki");
            A("s5d", "See each change with its value before and after, and put it back.", "Näet muutosten arvot ennen ja jälkeen ja voit palauttaa ne.");
            A("s6t", "Restore points", "Palautuspisteet");
            A("s6d", "Create, check and restore Windows restore points.", "Luo, tarkista ja palauta Windowsin palautuspisteitä.");
            A("slide_n", "Feature {0} of {1}", "Ominaisuus {0}/{1}");

            A("done_Install", "Jylli Tool {0} is installed", "Jylli Tool {0} on asennettu");
            A("done_Update", "Updated to {0}", "Päivitetty versioon {0}");
            A("done_Repair", "Jylli Tool is repaired", "Jylli Tool on korjattu");
            A("done_Downgrade", "Jylli Tool {0} is installed", "Jylli Tool {0} on asennettu");
            A("done_Uninstall", "Jylli Tool is uninstalled", "Jylli Tool on poistettu");
            A("done_opening", "Jylli Tool is opening. This window closes in {0} s.", "Jylli Tool avautuu. Ikkuna sulkeutuu {0} s kuluttua.");
            A("done_opened", "Jylli Tool is open.", "Jylli Tool on avattu.");
            A("done_idle", "Open it now, or close this window.", "Avaa se nyt tai sulje ikkuna.");
            A("done_launchfail", "Jylli Tool didn't open. Open its folder and start it from there.", "Jylli Tool ei avautunut. Avaa sen kansio ja käynnistä sieltä.");
            A("done_un_kept", "Your settings and history are still on this PC.", "Asetuksesi ja historiasi ovat yhä tällä koneella.");
            A("done_un_deleted", "The program, your settings and the history were deleted.", "Ohjelma, asetukset ja historia poistettiin.");
            A("done_un_partial", "The program is removed, but some data files couldn't be deleted.", "Ohjelma on poistettu, mutta joitakin tietoja ei voitu poistaa.");
            A("f_time", "Time", "Kesto");
            A("f_size", "Size on disk", "Koko levyllä");
            A("f_freed", "Space freed", "Tilaa vapautui");
            A("f_folder", "Folder", "Kansio");
            A("f_data", "Data folder", "Tietokansio");

            A("e_InUse_t", "A file is still in use", "Tiedosto on yhä käytössä");
            A("e_InUse", "Jylli Tool, or something started from its folder, is holding a file open. Close it or restart the PC, then try again.", "Jylli Tool tai sen kansiosta käynnistetty ohjelma pitää tiedostoa auki. Sulje se tai käynnistä kone uudelleen ja yritä sitten uudelleen.");
            A("e_Space_t", "Not enough disk space", "Levytila ei riitä");
            A("e_Space", "Free up space on the install drive and on the drive with Windows temporary files, then try again.", "Vapauta tilaa asennusasemalta ja Windowsin väliaikaistiedostojen asemalta ja yritä uudelleen.");
            A("e_Unpack_t", "Setup couldn't unpack its files", "Asennuspakettia ei voitu purkaa");
            A("e_Unpack", "The temporary folder may be full or blocked, or the download is damaged. If it keeps happening, download the installer again.", "Väliaikaiskansio voi olla täynnä tai estetty, tai lataus on vioittunut. Jos ongelma toistuu, lataa asennusohjelma uudelleen.");
            A("e_Blocked_t", "Windows blocked setup", "Windows esti asennuksen");
            A("e_Blocked", "Antivirus or a security policy stopped a file. Allow the installer in your security software, then try again.", "Virustorjunta tai suojauskäytäntö pysäytti tiedoston. Salli asennusohjelma suojausohjelmassa ja yritä uudelleen.");
            A("e_Missing_t", "Program files are missing", "Ohjelmatiedostoja puuttuu");
            A("e_Missing", "The uninstaller isn't complete in this folder. Run the Jylli Tool installer to repair it, then uninstall again.", "Poisto-ohjelma on vajaa tässä kansiossa. Korjaa Jylli Tool asennusohjelmalla ja poista se sitten uudelleen.");
            A("e_Verify_t", "The files weren't installed", "Tiedostot eivät asentuneet");
            A("e_Verify", "Setup ran, but the new version isn't in the folder. Check your antivirus quarantine, then try again.", "Asennus ajettiin, mutta uusi versio ei ole kansiossa. Tarkista virustorjunnan karanteeni ja yritä uudelleen.");
            A("e_Cancelled_t", "Setup was stopped", "Asennus keskeytettiin");
            A("e_Cancelled", "The installer was closed before it finished. Try again.", "Asennusohjelma suljettiin ennen kuin se valmistui. Yritä uudelleen.");
            A("e_Unknown_t", "Setup didn't finish", "Asennus ei valmistunut");
            A("e_Unknown", "Restart the PC and try again. The log shows what happened.", "Käynnistä kone uudelleen ja yritä uudelleen. Loki kertoo, mitä tapahtui.");
            A("e_un_t", "Uninstall didn't finish", "Poisto ei valmistunut");
            A("e_incomplete", "Jylli Tool is incomplete on this PC until setup finishes.", "Jylli Tool on vajaa, kunnes asennus saadaan valmiiksi.");
            A("e_present", "Jylli Tool is still in its folder.", "Jylli Tool on yhä kansiossaan.");
            A("e_code", "Exit code", "Paluukoodi");
            A("e_step", "Stopped at", "Keskeytyi vaiheessa");
            A("e_log", "Log file", "Lokitiedosto");
        }
    }
}
