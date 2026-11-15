#include <doctest/doctest.h>
#include <nlohmann/json.hpp>
#include "Core/Json.h"
#include "Core/View.h"
#include "TestSnapshots.h"

using namespace PvzLab;
using nlohmann::json;

TEST_CASE("a menu snapshot has a null board")
{
	Snapshot aMenu;
	aMenu.mScene = "menu";
	aMenu.mMode = "adventure";
	aMenu.mAppTicks = 42;

	json aJson = json::parse(SnapshotToJson(aMenu));
	CHECK(aJson.at("apiVersion") == kApiVersion);
	CHECK(aJson.at("view") == "full");
	CHECK(aJson.at("scene") == "menu");
	CHECK(aJson.at("appTicks") == 42);
	CHECK(aJson.at("board").is_null());
}

TEST_CASE("the plants' view's JSON leaves out hidden fields")
{
	json aJson = json::parse(SnapshotToJson(ScreenView(MakeLevelSnapshot())));
	CHECK(aJson.at("view") == "plants");

	const json& aBoard = aJson.at("board");
	CHECK(aBoard.at("levelName") == "1-1");
	CHECK(aBoard.at("sun") == 150);
	CHECK(aBoard.at("shovel") == false);
	CHECK(aBoard.at("lawn").at("rows").at(2) == "grass");
	CHECK(aBoard.at("seedPackets").at(0).at("plant") == "peashooter");

	const json& aNut = aBoard.at("plants").at(0);
	CHECK(aNut.at("damage") == "damaged");
	CHECK_FALSE(aNut.contains("health"));

	REQUIRE(aBoard.at("zombies").size() == 1);
	const json& aZombie = aBoard.at("zombies").at(0);
	CHECK(aZombie.at("x") == 600);
	CHECK(aZombie.at("helm").at("type") == "cone");
	CHECK(aZombie.at("shield").is_null());
	CHECK_FALSE(aZombie.at("helm").contains("health"));
	CHECK_FALSE(aZombie.contains("health"));

	const json& aProgress = aBoard.at("progress");
	CHECK(aProgress.at("meter") == 0.26);
	CHECK_FALSE(aProgress.contains("nextWaveIn"));
	CHECK_FALSE(aProgress.contains("upcomingWaves"));
}

TEST_CASE("a versus level's JSON shows the zombie side's points and types; the full view adds its pay table")
{
	json aFull = json::parse(SnapshotToJson(MakeVersusSnapshot()));
	const json& aVersus = aFull.at("versus");
	CHECK(aVersus.at("points") == 3);
	CHECK(aVersus.at("wave") == 7);
	CHECK(aVersus.at("types").at(0) == json{ { "zombie", "zombie" }, { "cost", 1 }, { "firstWave", 1 }, { "ready", true } });
	CHECK(aVersus.at("payTable").at(9) == 9);
	CHECK(aVersus.at("wavesAtStart").at(0).at(0) == "zombie");
	CHECK(aVersus.at("wavesNow").at(0).empty());
	CHECK(aVersus.at("waveHealthStart") == 0);
	CHECK(aVersus.at("waveHealthTarget") == -1);

	json aPlants = json::parse(SnapshotToJson(ScreenView(MakeVersusSnapshot())));
	const json& aShared = aPlants.at("versus");
	CHECK(aShared.at("points") == 3);
	CHECK(aShared.at("types").size() == 2);
	for (const char* aHidden : { "payTable", "wavesAtStart", "wavesNow", "waveHealthStart", "waveHealthTarget" })
	{
		CAPTURE(aHidden);
		CHECK_FALSE(aShared.contains(aHidden));
	}

	json aZombies = json::parse(SnapshotToJson(ZombiesView(MakeVersusSnapshot())));
	CHECK(aZombies.at("view") == "zombies");
	CHECK(aZombies.at("versus").at("points") == aShared.at("points"));
	CHECK(aZombies.at("versus").at("types") == aShared.at("types"));
}

TEST_CASE("only the zombie seat's JSON lists its held zombies and refunds; only the full view the ids it sent and a bungee's target")
{
	json aZombies = json::parse(SnapshotToJson(ZombiesView(MakeVersusSnapshot())));
	CHECK(aZombies.at("versus").at("held") == json::array({ json{ { "zombie", "zombie" }, { "row", 3 } } }));
	CHECK(aZombies.at("versus").at("refunds") == json::array({ json{ { "zombie", "conehead_zombie" }, { "row", 0 }, { "reason", "too_many_zombies" } } }));
	CHECK_FALSE(aZombies.at("versus").contains("sentIds"));

	json aPlants = json::parse(SnapshotToJson(ScreenView(MakeVersusSnapshot())));
	CHECK_FALSE(aPlants.at("versus").contains("held"));
	CHECK_FALSE(aPlants.at("versus").contains("refunds"));
	CHECK_FALSE(aPlants.at("board").at("zombies").at(1).contains("targetCol"));

	json aFull = json::parse(SnapshotToJson(MakeVersusSnapshot()));
	CHECK(aFull.at("versus").at("sentIds") == json::array({ 2002, 2003 }));
	CHECK(aFull.at("board").at("zombies").at(2).at("targetCol") == 4);
}

TEST_CASE("a sendZombie reply names the zombie and the points left, or says it's held")
{
	Reply aSent;
	aSent.mSentZombie = ZombieRef{ 4242, "conehead_zombie", 2 };
	aSent.mPoints = 1;
	json aJson = json::parse(ReplyToJson(aSent));
	CHECK(aJson.at("ok") == true);
	CHECK(aJson.at("zombie") == json{ { "id", 4242 }, { "type", "conehead_zombie" }, { "row", 2 } });
	CHECK(aJson.at("points") == 1);
	CHECK_FALSE(aJson.contains("held"));

	Reply aHeld;
	aHeld.mHeld = true;
	aHeld.mPoints = 5;
	json aHeldJson = json::parse(ReplyToJson(aHeld));
	CHECK(aHeldJson.at("held") == true);
	CHECK(aHeldJson.at("points") == 5);
	CHECK_FALSE(aHeldJson.contains("zombie"));

	Reply aRefused;
	aRefused.mProblem = CantSendZombie(SendReason::TooEarly, "pole_vaulting_zombie can't come before wave 5, and this is wave 4");
	json anError = json::parse(ReplyToJson(aRefused)).at("error");
	CHECK(anError.at("code") == "cant_send_zombie");
	CHECK(anError.at("reason") == "too_early");
}

TEST_CASE("without versus, the JSON has no versus field")
{
	CHECK_FALSE(json::parse(SnapshotToJson(MakeLevelSnapshot())).contains("versus"));
	CHECK_FALSE(json::parse(SnapshotToJson(ScreenView(MakeLevelSnapshot()))).contains("versus"));
	CHECK_FALSE(json::parse(SnapshotToJson(MakeLevelSnapshot())).contains("versusPending"));
}

TEST_CASE("every view shows an open seed chooser's picks and slots, and none has one once it closes (D63)")
{
	Snapshot aChoosing = MakeLevelSnapshot();
	aChoosing.mScene = "level_intro";
	aChoosing.mSeedChooser = SeedChooserInfo{ { "sunflower", "peashooter" }, 6 };
	for (const Snapshot& aView : { aChoosing, ScreenView(aChoosing), ZombiesView(aChoosing) })
		CHECK(json::parse(SnapshotToJson(aView)).at("seedChooser") == json{ { "picked", { "sunflower", "peashooter" } }, { "slots", 6 } });
	CHECK_FALSE(json::parse(SnapshotToJson(MakeLevelSnapshot())).contains("seedChooser"));
}

TEST_CASE("only the full view says a versus start is waiting for play to begin")
{
	Snapshot aWaiting = MakeLevelSnapshot();
	aWaiting.mVersusPending = true;
	CHECK(json::parse(SnapshotToJson(aWaiting)).at("versusPending") == true);
	CHECK_FALSE(json::parse(SnapshotToJson(ScreenView(aWaiting))).contains("versusPending"));
	CHECK_FALSE(json::parse(SnapshotToJson(ZombiesView(aWaiting))).contains("versusPending"));
}

TEST_CASE("the full view's JSON includes the hidden fields")
{
	json aJson = json::parse(SnapshotToJson(MakeLevelSnapshot()));
	const json& aBoard = aJson.at("board");
	CHECK(aBoard.at("plants").at(0).at("health").at("current") == 2000);
	CHECK(aBoard.at("zombies").size() == 2);
	CHECK(aBoard.at("progress").at("nextWaveIn") == 1800);
	CHECK(aBoard.at("progress").at("upcomingWaves").at(0).at(1) == "conehead_zombie");
}

TEST_CASE("snapshots say when the game's window is hidden, in every view")
{
	Snapshot aSnapshot = MakeLevelSnapshot();
	aSnapshot.mHidden = true;
	CHECK(json::parse(SnapshotToJson(ScreenView(aSnapshot))).at("hidden") == true);
	CHECK(json::parse(SnapshotToJson(ZombiesView(aSnapshot))).at("hidden") == true);
	CHECK(json::parse(SnapshotToJson(aSnapshot)).at("hidden") == true);
}

TEST_CASE("snapshots carry the clock, the shovel and where each packet can be planted")
{
	Snapshot aSnapshot = MakeLevelSnapshot();
	aSnapshot.mClock = ClockInfo{ "stepping", 20, 15 };
	aSnapshot.mBoard->mShovel = true;
	aSnapshot.mBoard->mSeedPackets[0].mPlantableTiles = { { 0, 2 }, { 1, 2 } };

	json aJson = json::parse(SnapshotToJson(ScreenView(aSnapshot)));
	CHECK(aJson.at("board").at("shovel") == true);
	CHECK(aJson.at("clock").at("state") == "stepping");
	CHECK(aJson.at("clock").at("speed") == 20);
	CHECK(aJson.at("clock").at("ticksLeft") == 15);
	CHECK(aJson.at("dialogOpen") == false);
	CHECK(aJson.at("hidden") == false);
	const json& aTiles = aJson.at("board").at("seedPackets").at(0).at("plantableTiles");
	REQUIRE(aTiles.size() == 2);
	CHECK(aTiles.at(1).at("col") == 1);
	CHECK(aTiles.at(1).at("row") == 2);
}

TEST_CASE("a successful reply says ok, with what happened")
{
	Reply aReply;
	aReply.mAppTicks = 900;
	aReply.mPlant = PlantRef{ 65536, "peashooter", 0, 2 };
	json aJson = json::parse(ReplyToJson(aReply));
	CHECK(ReplyStatus(aReply) == 200);
	CHECK(aJson.at("ok") == true);
	CHECK(aJson.at("appTicks") == 900);
	CHECK(aJson.at("plant").at("type") == "peashooter");
	CHECK(aJson.at("plant").at("row") == 2);
	CHECK_FALSE(aJson.contains("clock"));
	CHECK_FALSE(aJson.contains("zombies"));
}

TEST_CASE("a level start says which zombies its intro showed on the street")
{
	Reply aReply;
	aReply.mLevel = 21;
	aReply.mLevelName = "3-1";
	aReply.mZombies = { "zombie", "ducky_tube_zombie" };
	json aJson = json::parse(ReplyToJson(aReply));
	CHECK(aJson.at("levelName") == "3-1");
	CHECK(aJson.at("zombies") == json::array({ "zombie", "ducky_tube_zombie" }));
}

TEST_CASE("a refused request uses the error shape, with the game's reason")
{
	Reply aReply;
	aReply.mProblem = CantPlantHere(PlacementReason::NotOnWater, "peashooter can't go at column 2, row 2: it needs a lily pad");
	json aJson = json::parse(ReplyToJson(aReply));
	CHECK(ReplyStatus(aReply) == 409);
	CHECK_FALSE(aJson.contains("ok"));
	CHECK(aJson.at("error").at("code") == "cant_plant_here");
	CHECK(aJson.at("error").at("reason") == "not_on_water");
	CHECK(aJson.at("error").at("message") == "peashooter can't go at column 2, row 2: it needs a lily pad");
	CHECK_FALSE(aJson.at("error").contains("choices"));

	Problem aSeeds = MakeProblem(ProblemCode::BadSeeds);
	aSeeds.mChoices = { "peashooter", "sunflower" };
	aSeeds.mChoiceCosts = { 100, 50 };
	aSeeds.mPick = 1;
	aSeeds.mZombies = { "zombie", "conehead_zombie" };
	Reply aSeedsReply;
	aSeedsReply.mProblem = aSeeds;
	json aSeedsJson = json::parse(ReplyToJson(aSeedsReply));
	CHECK(aSeedsJson.at("error").at("choices") == json::array({ "peashooter", "sunflower" }));
	CHECK(aSeedsJson.at("error").at("costs") == json::array({ 100, 50 }));
	CHECK(aSeedsJson.at("error").at("pick") == 1);
	CHECK(aSeedsJson.at("error").at("zombies") == json::array({ "zombie", "conehead_zombie" }));
}

TEST_CASE("errors and health reports have a stable shape")
{
	json anError = json::parse(ErrorToJson("not_found", "no such route"));
	CHECK(anError.at("error").at("code") == "not_found");
	CHECK(anError.at("error").at("message") == "no such route");

	HealthReport aReport;
	aReport.mCommit = "abc1234";
	aReport.mScene = "menu";
	aReport.mLoaded = true;
	json aHealth = json::parse(HealthToJson(aReport));
	CHECK(aHealth.at("apiVersion") == kApiVersion);
	CHECK(aHealth.at("ok") == true);
	CHECK(aHealth.at("build").at("commit") == "abc1234");
	CHECK(aHealth.at("scene") == "menu");
	CHECK(aHealth.at("loaded") == true);

	HealthReport aStarting;
	json aStartingHealth = json::parse(HealthToJson(aStarting));
	CHECK(aStartingHealth.at("scene").is_null());
	CHECK(aStartingHealth.at("loaded") == false);
}
